"""
Song requests on the room WebSocket (WBS-9.6, FR-58, UC-24).
The rules are in test_song_requests.py; this file checks what clients see.
"""
import pytest
from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client

from apps.accounts.models import User
from apps.catalogue.models import Song
from apps.rooms import media, services, song_requests
from apps.rooms.consumers import RECENT_MESSAGES
from apps.rooms.models import ChatMessage, QueuedSong, Room

pytestmark = [pytest.mark.asyncio, pytest.mark.django_db(transaction=True)]

ORIGIN = (b"origin", b"http://testserver")
TIMEOUT = 2


@pytest.fixture(autouse=True)
def realtime_settings(settings):
    settings.ALLOWED_HOSTS = ["testserver"]
    settings.CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}
    settings.ROOM_RECONNECT_GRACE_SECONDS = 0.3
    settings.MEDIA_SERVER_SECRET = "s" * 40
    settings.BACKEND_BASE_URL = "http://backend.test"


@pytest.fixture
def go(monkeypatch):
    """Stands in for the Go media server; records every command sent to it 
    (as in test_playback.py)."""

    class FakeMediaServer:
        def __init__(self):
            self.calls = []
            self.down = False

        def send_control(self, room_id, command):
            if self.down:
                raise media.MediaServerError("connection refused")
            self.calls.append((room_id, command))
            return {"playing": True}

    fake = FakeMediaServer()
    monkeypatch.setattr(media, "send_control", fake.send_control)
    return fake


# The shared fixtures in src/backend/conftest.py do not reach tests/backend/.
@pytest.fixture
def listener(db):
    return User.objects.create_user("listener1", "listener1@example.com", "pw-123456!")


@pytest.fixture
def friend(db):
    return User.objects.create_user("friend1", "friend1@example.com", "pw-123456!")


@pytest.fixture
def musician(db):
    return User.objects.create_user(
        "artist1", "artist1@example.com", "pw-123456!", role=User.Role.MUSICIAN
    )


def make_song(artist, *, title="Night Shift", published=True):
    return Song.objects.create(
        artist=artist,
        title=title,
        is_published=published,
        rights_confirmed=published,
        duration_seconds=215,
        audio_file=SimpleUploadedFile("track.mp3", b"\x00" * 1024, content_type="audio/mpeg"),
    )


# --------------------------------------------------------------------------
# Helpers (same shape as test_chat.py and test_playback.py)
# --------------------------------------------------------------------------
create_room = sync_to_async(services.create_room)
join_room = sync_to_async(services.join_room)
song_for = sync_to_async(make_song)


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
    snapshot = await socket.receive_json_from(timeout=TIMEOUT)
    assert snapshot["type"] == "room.snapshot"
    return socket, snapshot["payload"]


async def next_of(socket, type_):
    while True:
        message = await socket.receive_json_from(timeout=TIMEOUT)
        if message["type"] == type_:
            return message["payload"]


async def none_of(socket, type_):
    """Assert no message of `type_` arrives (others are ignored)."""
    while not await socket.receive_nothing(timeout=0.2):
        message = await socket.receive_json_from(timeout=TIMEOUT)
        assert message["type"] != type_, message


async def send(socket, type_, **payload):
    await socket.send_json_to({"type": type_, "payload": payload})


async def error_code(socket):
    return (await next_of(socket, "error"))["code"]


async def room_with_two(listener, friend):
    room = await create_room(host=listener, name="Friday Night")
    await join_room(room_id=room.id, user=friend)
    host, _ = await connect(room.id, listener)
    guest, _ = await connect(room.id, friend)
    await next_of(host, "participant.online")
    return room, host, guest


async def requested(host, guest, song):
    """The guest requests `song`; returns the request id the host saw."""
    await send(guest, "song_request.create", song_id=song.id)
    return (await next_of(host, "chat.message"))["message"]["id"]


async def queued(host, guest, *songs):
    """The guest requests each song and the host approves it, in order."""
    for song in songs:
        await send(host, "song_request.approve", request_id=await requested(host, guest, song))
        await next_of(guest, "queue.changed")


async def close(*sockets):
    for socket in sockets:
        await socket.disconnect()


def user_ref(user):
    return {"id": user.id, "username": user.username}


def song_ref(song):
    return {"id": song.id, "title": song.title}


# --------------------------------------------------------------------------
# Requesting
# --------------------------------------------------------------------------
class TestRequesting:
    async def test_everyone_sees_a_new_request(self, listener, friend, musician):
        room, host, guest = await room_with_two(listener, friend)
        song = await song_for(musician)

        await send(guest, "song_request.create", song_id=song.id)

        for socket in (host, guest):
            message = (await next_of(socket, "chat.message"))["message"]
            assert message["kind"] == "request"
            assert message["author"] == user_ref(friend)
            assert message["song"] == song_ref(song)
            assert message["request_status"] == "pending"
        await close(host, guest)

    @pytest.mark.parametrize("song_id", ["abc", None, 999_999])
    async def test_unknown_songs_are_refused(self, listener, friend, song_id):
        room, host, guest = await room_with_two(listener, friend)

        await send(guest, "song_request.create", song_id=song_id)

        assert await error_code(guest) == "song_unavailable"
        await close(host, guest)

    async def test_unpublished_songs_are_refused(self, listener, friend, musician):
        room, host, guest = await room_with_two(listener, friend)
        draft = await song_for(musician, published=False)

        await send(guest, "song_request.create", song_id=draft.id)

        assert await error_code(guest) == "song_unavailable"
        await none_of(host, "chat.message")
        await close(host, guest)

    async def test_asking_twice_is_refused(self, listener, friend, musician):
        room, host, guest = await room_with_two(listener, friend)
        song = await song_for(musician)
        await requested(host, guest, song)

        await send(guest, "song_request.create", song_id=song.id)

        error = await next_of(guest, "error")
        assert error["code"] == "already_requested"
        assert error["action"] == "song_request.create"
        await close(host, guest)

    async def test_pending_requests_stay_in_the_snapshot_after_a_long_chat(
        self, listener, friend, musician
    ):
        room, host, guest = await room_with_two(listener, friend)
        request_id = await requested(host, guest, await song_for(musician))
        await sync_to_async(ChatMessage.objects.bulk_create)(
            [
                ChatMessage(room_id=room.id, author=friend, text=f"hi {i}")
                for i in range(RECENT_MESSAGES)
            ]
        )

        again, snapshot = await connect(room.id, friend)

        assert request_id not in [m["id"] for m in snapshot["recent_messages"]]
        assert [m["id"] for m in snapshot["pending_song_requests"]] == [request_id]
        await close(host, guest, again)


# --------------------------------------------------------------------------
# The host decides
# --------------------------------------------------------------------------
class TestDeciding:
    async def test_approving_queues_the_song_for_everyone(self, listener, friend, musician):
        room, host, guest = await room_with_two(listener, friend)
        song = await song_for(musician)
        request_id = await requested(host, guest, song)

        await send(host, "song_request.approve", request_id=request_id)

        for socket in (host, guest):
            updated = (await next_of(socket, "song_request.updated"))["message"]
            assert (updated["id"], updated["request_status"]) == (request_id, "queued")
            queue = (await next_of(socket, "queue.changed"))["queue"]
            assert [item["song"] for item in queue] == [song_ref(song)]
            assert queue[0]["requested_by"] == user_ref(friend)
        await close(host, guest)

    async def test_rejecting_changes_only_the_status(self, listener, friend, musician):
        room, host, guest = await room_with_two(listener, friend)
        request_id = await requested(host, guest, await song_for(musician))

        await send(host, "song_request.reject", request_id=request_id)

        updated = (await next_of(guest, "song_request.updated"))["message"]
        assert updated["request_status"] == "rejected"
        await none_of(guest, "queue.changed")
        await close(host, guest)

    async def test_only_the_host_decides(self, listener, friend, musician):
        room, host, guest = await room_with_two(listener, friend)
        request_id = await requested(host, guest, await song_for(musician))

        await send(guest, "song_request.approve", request_id=request_id)

        error = await next_of(guest, "error")
        assert error["code"] == "not_host"
        assert error["action"] == "song_request.approve"
        await none_of(host, "song_request.updated")
        await close(host, guest)

    async def test_answering_twice_is_refused(self, listener, friend, musician):
        room, host, guest = await room_with_two(listener, friend)
        request_id = await requested(host, guest, await song_for(musician))
        await send(host, "song_request.reject", request_id=request_id)
        await next_of(host, "song_request.updated")

        await send(host, "song_request.approve", request_id=request_id)

        error = await next_of(host, "error")
        assert error["code"] == "already_decided"
        assert error["action"] == "song_request.approve"
        await close(host, guest)

    @pytest.mark.parametrize("request_id", [999_999, "abc", None])
    async def test_unknown_requests_get_an_error(self, listener, friend, request_id):
        room, host, guest = await room_with_two(listener, friend)

        await send(host, "song_request.approve", request_id=request_id)

        assert await error_code(host) == "not_found"
        await close(host, guest)


# --------------------------------------------------------------------------
# The queue
# --------------------------------------------------------------------------
class TestQueue:
    async def test_the_snapshot_includes_the_queue(self, listener, friend, musician):
        room, host, guest = await room_with_two(listener, friend)
        song = await song_for(musician)
        await send(host, "song_request.approve", request_id=await requested(host, guest, song))
        await next_of(guest, "queue.changed")

        again, snapshot = await connect(room.id, friend)  # a second tab, or a reconnect

        assert [item["song"] for item in snapshot["queue"]] == [song_ref(song)]
        await close(host, guest, again)

    async def test_taking_the_next_song_updates_everyone(self, listener, friend, musician):
        room, host, guest = await room_with_two(listener, friend)
        song = await song_for(musician)
        await send(host, "song_request.approve", request_id=await requested(host, guest, song))
        await next_of(guest, "queue.changed")

        current = await sync_to_async(Room.objects.get)(pk=room.pk)
        taken = await sync_to_async(song_requests.next_in_queue)(current)

        assert taken.id == song.id
        assert (await next_of(guest, "queue.changed"))["queue"] == []
        await close(host, guest)


# --------------------------------------------------------------------------
# Playing the next song (option A, agreed with Kağan)
# --------------------------------------------------------------------------
class TestPlayNext:
    async def test_host_starts_the_next_queued_song(self, listener, friend, musician, go):
        room, host, guest = await room_with_two(listener, friend)
        first = await song_for(musician, title="First")
        second = await song_for(musician, title="Second")
        await queued(host, guest, first, second)

        await send(host, "playback.next")

        queue = (await next_of(guest, "queue.changed"))["queue"]
        assert [item["song"] for item in queue] == [song_ref(second)]
        changed = await next_of(guest, "playback.changed")
        assert (changed["song"]["id"], changed["playing"]) == (first.id, True)
        [(_, command)] = go.calls
        assert command["action"] == "load"
        await close(host, guest)

    async def test_an_empty_queue_gets_an_error(self, listener, friend, go):
        room, host, guest = await room_with_two(listener, friend)

        await send(host, "playback.next")

        assert await error_code(host) == "queue_empty"
        assert go.calls == []
        await close(host, guest)

    async def test_only_the_host_plays_the_next_song(self, listener, friend, musician, go):
        room, host, guest = await room_with_two(listener, friend)
        await queued(host, guest, await song_for(musician))

        await send(guest, "playback.next")

        error = await next_of(guest, "error")
        assert error["code"] == "not_host"
        assert error["action"] == "playback.next"
        await none_of(guest, "queue.changed")
        assert go.calls == []
        await close(host, guest)

    async def test_the_song_stays_queued_if_the_media_server_is_down(
        self, listener, friend, musician, go
    ):
        room, host, guest = await room_with_two(listener, friend)
        song = await song_for(musician)
        await queued(host, guest, song)
        go.down = True

        await send(host, "playback.next")

        assert await error_code(host) == "media_unavailable"
        await none_of(guest, "queue.changed")
        again, snapshot = await connect(room.id, friend)
        assert [item["song"] for item in snapshot["queue"]] == [song_ref(song)]
        await close(host, guest, again)

    async def test_unpublished_songs_leave_the_queue_even_if_none_is_playable(
        self, listener, friend, musician, go
    ):
        room, host, guest = await room_with_two(listener, friend)
        song = await song_for(musician)
        await queued(host, guest, song)
        await sync_to_async(Song.objects.filter(pk=song.pk).update)(is_published=False)

        await send(host, "playback.next")

        assert await error_code(host) == "queue_empty"
        assert not await sync_to_async(QueuedSong.objects.filter(room_id=room.id).exists)()
        assert go.calls == []
        await close(host, guest)
