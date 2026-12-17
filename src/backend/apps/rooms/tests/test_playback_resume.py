"""
The media server keeps songs in memory only. After it restarts, play and seek
load the room's song again where it was, or drop a song that can't be played.
"""
import urllib.error
from datetime import timedelta

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone

from apps.rooms import media, playback
from apps.rooms.models import Room, RoomParticipant

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def configured(settings, monkeypatch):
    settings.MEDIA_SERVER_SECRET = "test-secret-that-is-long-enough-for-hs256"
    monkeypatch.setattr(playback, "_audio_url", lambda song: f"http://media.test/{song.id}.mp3")
    announced = []
    monkeypatch.setattr(
        playback.realtime, "playback_changed", lambda room_id, song, on: announced.append(on)
    )


class FakeMediaServer:
    """Records commands; `restarted` answers play/seek like a fresh server (409)."""

    def __init__(self, *, restarted=False, position=None):
        self.restarted = restarted
        self.position = position
        self.commands = []

    def __call__(self, room_id, command):
        self.commands.append(command)
        action = command["action"]
        if action == "load":
            self.restarted = False
        elif action in ("play", "seek") and self.restarted:
            raise media.NothingLoaded("409 nothing loaded")
        if self.restarted:
            return {"playing": False, "position": 0, "song": None}
        return {"playing": action == "play", "position": self.position or 0, "song": {"id": 1}}

    def actions(self):
        return [c["action"] for c in self.commands]


@pytest.fixture
def server(monkeypatch):
    def install(**kwargs):
        fake = FakeMediaServer(**kwargs)
        monkeypatch.setattr(media, "send_control", fake)
        return fake
    return install


@pytest.fixture
def song(musician):
    audio = SimpleUploadedFile("t.mp3", b"\x00", content_type="audio/mpeg")
    from apps.catalogue.models import Song

    return Song.objects.create(
        artist=musician, title="Tourniquet", audio_file=audio,
        is_published=True, rights_confirmed=True, duration_seconds=240,
    )


@pytest.fixture
def room(musician, song):
    room = Room.objects.create(name="friday", host=musician, current_song=song)
    RoomParticipant.objects.create(room=room, user=musician)
    return room


def set_state(room, *, playing, position, ago=0):
    room.is_playing = playing
    room.position_seconds = position
    room.playing_since = timezone.now() - timedelta(seconds=ago) if playing else None
    room.save()


def test_django_follows_the_position_while_playing(room):
    set_state(room, playing=True, position=10, ago=30)
    assert playback.resume_position(room) == pytest.approx(40, abs=1)
    set_state(room, playing=False, position=55)
    assert playback.resume_position(room) == 55


def test_the_position_stops_at_the_end_of_the_song(room):
    set_state(room, playing=True, position=200, ago=500)
    assert playback.resume_position(room) == 240


def test_pause_remembers_where_the_media_server_was(room, musician, server):
    set_state(room, playing=True, position=0, ago=5)
    server(position=73.5)
    playback.pause(room_id=room.id, user=musician)
    room.refresh_from_db()
    assert (room.is_playing, room.position_seconds, room.playing_since) == (False, 73.5, None)


def test_play_after_a_restart_picks_the_paused_song_up_where_it_was(room, musician, server):
    set_state(room, playing=False, position=73.5)
    fake = server(restarted=True)
    playback.play(room_id=room.id, user=musician)

    assert fake.actions() == ["play", "load", "seek", "play"]
    load, seek = fake.commands[1], fake.commands[2]
    assert load["song"] == {"id": room.current_song.id, "title": "Tourniquet"}
    assert load["play"] is False
    assert seek["position"] == 73.5
    room.refresh_from_db()
    assert room.is_playing and room.position_seconds == 73.5


def test_a_song_that_was_playing_continues_from_about_where_it_got_to(room, musician, server):
    set_state(room, playing=True, position=20, ago=60)  # the server died a while ago
    fake = server(restarted=True)
    playback.play(room_id=room.id, user=musician)
    assert fake.commands[2]["position"] == pytest.approx(80, abs=1)


def test_a_finished_song_starts_over(room, musician, server):
    set_state(room, playing=True, position=230, ago=60)
    fake = server(restarted=True)
    playback.play(room_id=room.id, user=musician)
    assert fake.actions() == ["play", "load", "play"]
    room.refresh_from_db()
    assert room.position_seconds == 0


def test_pause_after_a_restart_keeps_djangos_position(room, musician, server):
    set_state(room, playing=False, position=42)
    server(restarted=True)
    playback.pause(room_id=room.id, user=musician)
    room.refresh_from_db()
    assert room.position_seconds == 42


def test_seek_after_a_restart_loads_the_song_at_the_new_place(room, musician, server):
    set_state(room, playing=False, position=10)
    fake = server(restarted=True)
    playback.seek(room_id=room.id, user=musician, position=120)
    assert fake.actions() == ["seek", "load", "seek"]  # paused: stays paused
    assert fake.commands[2]["position"] == 120
    room.refresh_from_db()
    assert room.position_seconds == 120 and not room.is_playing


def test_seek_while_playing_after_a_restart_plays_on(room, musician, server):
    set_state(room, playing=True, position=10, ago=1)
    fake = server(restarted=True)
    playback.seek(room_id=room.id, user=musician, position=120)
    assert fake.actions() == ["seek", "load", "seek", "play"]


def test_a_song_that_cannot_be_played_any_more_is_dropped(room, musician, server, song):
    set_state(room, playing=False, position=10)
    song.is_published = False
    song.save()
    fake = server(restarted=True)
    result = playback.play(room_id=room.id, user=musician)
    assert fake.commands == []
    assert result.current_song is None
    room.refresh_from_db()
    assert room.current_song is None and not room.is_playing


def test_load_starts_the_clock_from_the_beginning(room, musician, server, song):
    set_state(room, playing=False, position=99)
    server()
    playback.load(room_id=room.id, user=musician, song_id=song.id)
    room.refresh_from_db()
    assert room.is_playing and room.position_seconds == 0 and room.playing_since is not None


def test_a_409_from_the_media_server_means_nothing_loaded(settings, monkeypatch):
    settings.MEDIA_SERVER_SECRET = "test-secret-that-is-long-enough-for-hs256"
    settings.MEDIA_SERVER_URL = "http://media.test"

    def refuse(request, timeout):
        raise urllib.error.HTTPError(request.full_url, 409, "Conflict", {}, None)

    monkeypatch.setattr(media.urllib.request, "urlopen", refuse)
    with pytest.raises(media.NothingLoaded):
        media.send_control(1, {"action": "play"})


def test_other_refusals_are_still_errors(settings, monkeypatch):
    settings.MEDIA_SERVER_SECRET = "test-secret-that-is-long-enough-for-hs256"
    settings.MEDIA_SERVER_URL = "http://media.test"

    def refuse(request, timeout):
        raise urllib.error.HTTPError(request.full_url, 502, "Bad Gateway", {}, None)

    monkeypatch.setattr(media.urllib.request, "urlopen", refuse)
    with pytest.raises(media.MediaServerError) as info:
        media.send_control(1, {"action": "play"})
    assert not isinstance(info.value, media.NothingLoaded)
