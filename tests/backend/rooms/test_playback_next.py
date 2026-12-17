"""
Moving on when a song ends happens once (WBS-11.2, WBS-9.6). Every client of
the host and co-hosts (web, phone, several tabs) sends playback.next with
`after` = the song that ended; only the first may take a song off the queue.
"""
from datetime import timedelta

import pytest
from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client
from django.utils import timezone

from apps.accounts.models import User
from apps.catalogue.models import Song
from apps.rooms import media, playback, services, song_requests
from apps.rooms.models import QueuedSong, Room

ORIGIN = (b"origin", b"http://testserver")
TIMEOUT = 2


@pytest.fixture(autouse=True)
def media_settings(settings):
    settings.ALLOWED_HOSTS = ["testserver"]
    settings.CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}
    settings.MEDIA_SERVER_SECRET = "s" * 40
    settings.BACKEND_BASE_URL = "http://backend.test"


@pytest.fixture
def go(monkeypatch):
    """Records the songs loaded on the media server."""
    loaded = []

    def send_control(room_id, command):
        if command["action"] == "load":
            loaded.append(command["song"]["title"])
        return {"playing": True, "song": command.get("song")}

    monkeypatch.setattr(media, "send_control", send_control)
    return loaded


@pytest.fixture
def friend(db):
    return User.objects.create_user("friend1", "friend1@example.com", "pw-123456!")


def make_song(artist, title, duration=200):
    return Song.objects.create(
        artist=artist, title=title, is_published=True, rights_confirmed=True,
        duration_seconds=duration,
        audio_file=SimpleUploadedFile("t.mp3", b"\x00" * 64, content_type="audio/mpeg"),
    )


def setup_room(host, friend, musician, *queued):
    """A room playing "Now" that has reached its end, with `queued` waiting."""
    room = services.create_room(host=host, name="Friday")
    services.join_room(room_id=room.id, user=friend)
    now = make_song(musician, "Now")
    Room.objects.filter(pk=room.pk).update(
        current_song=now, is_playing=True, position_seconds=0,
        playing_since=timezone.now() - timedelta(seconds=now.duration_seconds),
    )
    for title in queued:
        song_requests.add_to_queue(
            room_id=room.id, host=host, song_id=make_song(musician, title).id
        )
    return room, now


def queue_of(room):
    return [item.song.title for item in QueuedSong.objects.filter(room=room)]


def ended(room, user, song):
    return playback.play_next(room_id=room.id, user=user, after=song.id)


@pytest.mark.django_db
class TestASongEnded:
    def test_the_first_client_moves_on(self, listener, friend, musician, go):
        room, now = setup_room(listener, friend, musician, "A", "B")
        ended(room, listener, now)
        assert go == ["A"]
        assert queue_of(room) == ["B"]

    def test_the_others_are_ignored(self, listener, friend, musician, go):
        """Web and phone both saw "Now" end: only one song is taken off."""
        room, now = setup_room(listener, friend, musician, "A", "B")
        ended(room, listener, now)
        with pytest.raises(playback.AlreadyMovedOn):
            ended(room, listener, now)
        assert go == ["A"]
        assert queue_of(room) == ["B"]

    def test_the_same_song_twice_in_a_row_is_played_twice(self, listener, friend, musician, go):
        room, now = setup_room(listener, friend, musician)
        song_requests.add_to_queue(room_id=room.id, host=listener, song_id=now.id)
        song_requests.add_to_queue(
            room_id=room.id, host=listener, song_id=make_song(musician, "B").id
        )
        ended(room, listener, now)  # "Now" starts again
        with pytest.raises(playback.AlreadyMovedOn):
            ended(room, listener, now)  # a late message about the first play
        assert go == ["Now"]
        assert queue_of(room) == ["B"]

    def test_a_song_that_has_not_got_far_has_not_ended(self, listener, friend, musician, go):
        room, now = setup_room(listener, friend, musician, "A")
        Room.objects.filter(pk=room.pk).update(playing_since=timezone.now())
        with pytest.raises(playback.AlreadyMovedOn):
            ended(room, listener, now)
        assert go == []

    def test_a_cohost_can_move_on_and_the_host_is_then_ignored(
        self, listener, friend, musician, go
    ):
        room, now = setup_room(listener, friend, musician, "A", "B")
        services.set_cohost(room_id=room.id, host=listener, user_id=friend.id, cohost=True)
        ended(room, friend, now)
        with pytest.raises(playback.AlreadyMovedOn):
            ended(room, listener, now)
        assert go == ["A"]

    def test_play_next_without_after_always_moves_on(self, listener, friend, musician, go):
        room, now = setup_room(listener, friend, musician, "A", "B")
        playback.play_next(room_id=room.id, user=listener)
        playback.play_next(room_id=room.id, user=listener)
        assert go == ["A", "B"]

    def test_listeners_still_cannot(self, listener, friend, musician, go):
        room, now = setup_room(listener, friend, musician, "A")
        with pytest.raises(services.NotHost):
            ended(room, friend, now)


# --------------------------------------------------------------------------
# On the socket: duplicates are ignored without an error
# --------------------------------------------------------------------------
@sync_to_async
def session_cookie(user) -> bytes:
    client = Client()
    client.force_login(user)
    return f"sessionid={client.cookies['sessionid'].value}".encode()


async def connect(room_id, user):
    from config.asgi import application

    socket = WebsocketCommunicator(
        application, f"/ws/rooms/{room_id}/",
        headers=[ORIGIN, (b"cookie", await session_cookie(user))],
    )
    connected, _ = await socket.connect(timeout=TIMEOUT)
    assert connected
    await socket.receive_json_from(timeout=TIMEOUT)  # room.snapshot
    return socket


async def messages(socket):
    out = []
    while not await socket.receive_nothing(timeout=0.3):
        out.append(await socket.receive_json_from(timeout=TIMEOUT))
    return out


@pytest.mark.asyncio
@pytest.mark.django_db(transaction=True)
async def test_web_and_phone_both_say_the_song_ended(listener, friend, musician, go):
    room, now = await sync_to_async(setup_room)(listener, friend, musician, "A", "B")
    web = await connect(room.id, listener)
    phone = await connect(room.id, listener)
    for socket in (web, phone):
        await socket.send_json_to({"type": "playback.next", "payload": {"after": now.id}})
    received = await messages(web) + await messages(phone)

    assert go == ["A"]
    assert await sync_to_async(queue_of)(room) == ["B"]
    assert not [m for m in received if m["type"] == "error"]
    await web.disconnect()
    await phone.disconnect()


@pytest.mark.asyncio
@pytest.mark.django_db(transaction=True)
@pytest.mark.parametrize("after", ["3", 1.5, True])
async def test_after_must_be_a_song_id(listener, friend, musician, go, after):
    room, _ = await sync_to_async(setup_room)(listener, friend, musician, "A")
    web = await connect(room.id, listener)
    await web.send_json_to({"type": "playback.next", "payload": {"after": after}})
    errors = [m for m in await messages(web) if m["type"] == "error"]
    assert [e["payload"]["code"] for e in errors] == ["message_invalid"]
    assert go == []
    await web.disconnect()


@pytest.mark.asyncio
@pytest.mark.django_db(transaction=True)
async def test_an_empty_queue_is_no_error_when_a_song_ends(listener, friend, musician, go):
    room, now = await sync_to_async(setup_room)(listener, friend, musician)
    web = await connect(room.id, listener)
    await web.send_json_to({"type": "playback.next", "payload": {"after": now.id}})
    assert not [m for m in await messages(web) if m["type"] == "error"]
    await web.disconnect()
