"""
Synchronized room playback, Django side (WBS-11.2, FR-32-FR-34).
Written before the code (test-first).

The host controls playback on the room WebSocket. Django checks that they are
the current host (FR-34) and that the song can be played, then tells the Go
media server what to do, with a fresh stream URL and a short-lived "control"
token. Go streams the audio to everyone over WebRTC; the position travels on
its data channel, not on the room socket (ADR 0001, plan v4).

These tests replace the call to Go with a recorder; test_media_control.py
tests the real HTTP call.
"""
import pytest
from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from django.core.files.uploadedfile import SimpleUploadedFile
from django.test import Client

from apps.accounts.models import User
from apps.catalogue.models import Song
from apps.rooms import media, services
from apps.rooms.models import Room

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
    """Stands in for the Go media server; records every command sent to it."""

    class FakeMediaServer:
        def __init__(self):
            self.calls = []
            self.down = False

        def send_control(self, room_id, command):
            if self.down:
                raise media.MediaServerError("connection refused")
            self.calls.append((room_id, command))
            return {"playing": command.get("play", command["action"] == "play")}

        @property
        def actions(self):
            return [command["action"] for _, command in self.calls]

    fake = FakeMediaServer()
    monkeypatch.setattr(media, "send_control", fake.send_control)
    return fake


@pytest.fixture
def friend(db):
    return User.objects.create_user("friend1", "friend1@example.com", "pw-123456!")


def make_song(artist, *, title="Night Shift", published=True, audio=True, duration=215):
    return Song.objects.create(
        artist=artist,
        title=title,
        is_published=published,
        rights_confirmed=published,
        duration_seconds=duration,
        audio_file=(
            SimpleUploadedFile("track.mp3", b"\x00" * 1024, content_type="audio/mpeg")
            if audio else None
        ),
    )


# --------------------------------------------------------------------------
# Helpers (same shape as test_presence.py)
# --------------------------------------------------------------------------
create_room = sync_to_async(services.create_room)
join_room = sync_to_async(services.join_room)
leave_room = sync_to_async(services.leave_room)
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


@sync_to_async
def reload(room) -> Room:
    return Room.objects.get(pk=room.pk)


async def room_with_two(listener, friend):
    room = await create_room(host=listener, name="Friday Night")
    await join_room(room_id=room.id, user=friend)
    host, _ = await connect(room.id, listener)
    guest, _ = await connect(room.id, friend)
    await next_of(host, "participant.online")
    return room, host, guest


async def loaded(listener, friend, musician, go):
    """A room whose host has loaded and started a song."""
    room, host, guest = await room_with_two(listener, friend)
    song = await song_for(musician)
    await send(host, "playback.load", song_id=song.id)
    await next_of(guest, "playback.changed")
    go.calls.clear()
    return room, host, guest, song


# --------------------------------------------------------------------------
# Loading a song
# --------------------------------------------------------------------------
class TestLoad:
    async def test_host_loads_a_song_and_everyone_hears_about_it(
        self, listener, friend, musician, go
    ):
        room, host, guest = await room_with_two(listener, friend)
        song = await song_for(musician, duration=215)

        await send(host, "playback.load", song_id=song.id)
        for socket in (host, guest):
            changed = await next_of(socket, "playback.changed")
            assert changed["song"] == {"id": song.id, "title": "Night Shift",
                                       "duration_seconds": 215}
            assert changed["playing"] is True

        [(room_id, command)] = go.calls
        assert room_id == room.id
        assert command["action"] == "load"
        assert command["url"].startswith("http://backend.test/")
        assert command["song"] == {"id": song.id, "title": "Night Shift"}
        assert command["duration"] == 215
        assert command["play"] is True

        saved = await reload(room)
        assert saved.current_song_id == song.id
        assert saved.is_playing
        await host.disconnect()
        await guest.disconnect()

    async def test_only_the_host_controls_playback(self, listener, friend, musician, go):
        """FR-34, checked on the server."""
        room, host, guest = await room_with_two(listener, friend)
        song = await song_for(musician)
        for type_, payload in [
            ("playback.load", {"song_id": song.id}),
            ("playback.play", {}),
            ("playback.pause", {}),
            ("playback.seek", {"position": 10}),
        ]:
            await send(guest, type_, **payload)
            assert (await next_of(guest, "error"))["code"] == "not_host"
        assert go.calls == []
        await none_of(host, "playback.changed")
        await host.disconnect()
        await guest.disconnect()

    @pytest.mark.parametrize("kind", ["unpublished", "no audio", "missing", "not a number"])
    async def test_songs_that_cannot_be_played_are_refused(
        self, listener, friend, musician, go, kind
    ):
        room, host, guest = await room_with_two(listener, friend)
        if kind == "missing":
            song_id = 999_999
        elif kind == "not a number":
            song_id = "abc"
        else:
            song_id = (await song_for(
                musician, published=kind != "unpublished", audio=kind != "no audio"
            )).id

        await send(host, "playback.load", song_id=song_id)
        assert (await next_of(host, "error"))["code"] == "song_unavailable"
        assert go.calls == []
        assert (await reload(room)).current_song_id is None
        await host.disconnect()
        await guest.disconnect()

    async def test_song_without_a_known_length_lets_the_media_server_measure_it(
        self, listener, friend, musician, go
    ):
        room, host, guest = await room_with_two(listener, friend)
        song = await song_for(musician, duration=None)
        await send(host, "playback.load", song_id=song.id)
        await next_of(host, "playback.changed")
        assert go.calls[0][1]["duration"] == 0
        await host.disconnect()
        await guest.disconnect()


# --------------------------------------------------------------------------
# Play, pause, seek
# --------------------------------------------------------------------------
class TestControls:
    async def test_pause_and_play(self, listener, friend, musician, go):
        room, host, guest, song = await loaded(listener, friend, musician, go)

        await send(host, "playback.pause")
        assert (await next_of(guest, "playback.changed"))["playing"] is False
        assert go.calls[-1][1] == {"action": "pause"}
        assert not (await reload(room)).is_playing

        await send(host, "playback.play")
        assert (await next_of(guest, "playback.changed"))["playing"] is True
        assert (await reload(room)).is_playing
        await host.disconnect()
        await guest.disconnect()

    async def test_play_and_seek_send_a_fresh_stream_url(self, listener, friend, musician, go):
        """Stream URLs expire; every command that reopens the audio brings a new one."""
        room, host, guest, song = await loaded(listener, friend, musician, go)
        await send(host, "playback.play")
        await next_of(guest, "playback.changed")
        await send(host, "playback.seek", position=30)
        await none_of(guest, "error")

        play, seek = (command for _, command in go.calls)
        assert play["action"] == "play" and play["url"].startswith("http://backend.test/")
        assert seek == {"action": "seek", "position": 30.0, "url": seek["url"]}
        assert seek["url"].startswith("http://backend.test/")
        await host.disconnect()
        await guest.disconnect()

    async def test_seek_does_not_announce_on_the_room_socket(
        self, listener, friend, musician, go
    ):
        """The position travels on the media server's data channel (plan v4)."""
        room, host, guest, song = await loaded(listener, friend, musician, go)
        await send(host, "playback.seek", position=30)
        await none_of(guest, "playback.changed")
        assert go.actions == ["seek"]
        await host.disconnect()
        await guest.disconnect()

    @pytest.mark.parametrize("position", [-1, "abc", None, True, 216])
    async def test_bad_seek_positions_are_refused(
        self, listener, friend, musician, go, position
    ):
        room, host, guest, song = await loaded(listener, friend, musician, go)  # 215 s long
        await send(host, "playback.seek", position=position)
        assert (await next_of(host, "error"))["code"] == "message_invalid"
        assert go.calls == []
        await host.disconnect()
        await guest.disconnect()

    @pytest.mark.parametrize("type_", ["playback.play", "playback.pause", "playback.seek"])
    async def test_nothing_to_control_before_a_song_is_loaded(
        self, listener, friend, go, type_
    ):
        room, host, guest = await room_with_two(listener, friend)
        await send(host, type_, position=0)
        assert (await next_of(host, "error"))["code"] == "nothing_loaded"
        assert go.calls == []
        await host.disconnect()
        await guest.disconnect()


# --------------------------------------------------------------------------
# When the media server cannot be reached
# --------------------------------------------------------------------------
class TestMediaServerDown:
    async def test_host_is_told_and_nothing_changes(self, listener, friend, musician, go):
        room, host, guest = await room_with_two(listener, friend)
        song = await song_for(musician)
        go.down = True

        await send(host, "playback.load", song_id=song.id)
        assert (await next_of(host, "error"))["code"] == "media_unavailable"
        await none_of(guest, "playback.changed")
        assert (await reload(room)).current_song_id is None
        await host.disconnect()
        await guest.disconnect()

    async def test_pause_failure_keeps_the_room_playing(self, listener, friend, musician, go):
        room, host, guest, song = await loaded(listener, friend, musician, go)
        go.down = True
        await send(host, "playback.pause")
        assert (await next_of(host, "error"))["code"] == "media_unavailable"
        assert (await reload(room)).is_playing
        await host.disconnect()
        await guest.disconnect()

    async def test_no_media_server_configured(self, listener, friend, musician, go, settings):
        settings.MEDIA_SERVER_SECRET = ""
        room, host, guest = await room_with_two(listener, friend)
        song = await song_for(musician)
        await send(host, "playback.load", song_id=song.id)
        assert (await next_of(host, "error"))["code"] == "media_unavailable"
        assert go.calls == []
        await host.disconnect()
        await guest.disconnect()


# --------------------------------------------------------------------------
# Late joiners, host changes, closing
# --------------------------------------------------------------------------
class TestRoomState:
    async def test_snapshot_shows_what_is_playing(self, listener, friend, musician, go):
        room, host, guest, song = await loaded(listener, friend, musician, go)
        late, snapshot = await connect(room.id, listener)  # e.g. a second device
        assert snapshot["playback"] == {
            "song": {"id": song.id, "title": "Night Shift", "duration_seconds": 215},
            "playing": True,
        }
        await late.disconnect()
        await host.disconnect()
        await guest.disconnect()

    async def test_snapshot_before_anything_is_loaded(self, listener):
        room = await create_room(host=listener, name="Friday Night")
        socket, snapshot = await connect(room.id, listener)
        assert snapshot["playback"] == {"song": None, "playing": False}
        await socket.disconnect()

    async def test_new_host_takes_over_the_controls(self, listener, friend, musician, go):
        room, host, guest, song = await loaded(listener, friend, musician, go)
        await host.disconnect()
        await leave_room(room_id=room.id, user=listener)
        await next_of(guest, "host.changed")

        await send(guest, "playback.pause")
        assert (await next_of(guest, "playback.changed"))["playing"] is False
        assert go.actions == ["pause"]
        await guest.disconnect()

    async def test_closing_the_room_stops_playback(self, listener, musician, go):
        room = await create_room(host=listener, name="Friday Night")
        song = await song_for(musician)
        host, _ = await connect(room.id, listener)
        await send(host, "playback.load", song_id=song.id)
        await next_of(host, "playback.changed")
        await host.disconnect()

        await leave_room(room_id=room.id, user=listener)
        saved = await reload(room)
        assert saved.current_song_id is None
        assert not saved.is_playing
