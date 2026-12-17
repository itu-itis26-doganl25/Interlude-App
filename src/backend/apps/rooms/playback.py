"""
Room playback control (WBS-11.2, FR-32-FR-34).

The host controls playback on the room WebSocket; the consumer calls these
functions. Each one checks that the user is the room's host or a co-host (FR-34)
and that there is something to play, then sends the command to the Go media
server, which streams the audio to everyone over WebRTC. Commands that open
the audio (load, play, seek) carry a fresh stream URL, because stream URLs
expire (WBS-8.1).

Only the song and playing/paused are kept here and announced on the room
socket; the position travels on the media server's data channel (ADR 0001).
If the media server fails, nothing changes.
"""
from django.conf import settings
from django.db import transaction

from apps.catalogue.models import Song
from apps.catalogue.streaming import AudioUnavailable, StorageUnavailable, stream_url

from . import media, realtime, song_requests
from .models import Room
from .services import NotHost, RoomClosed, controls_music


class SongUnavailable(Exception):
    """The song does not exist, is not published, or has no audio."""


class NothingLoaded(Exception):
    """Play, pause or seek before the host chose a song."""


class InvalidPosition(Exception):
    """A seek position that is not a number within the song."""


class QueueEmpty(Exception):
    """Play next with no song waiting in the room queue (WBS-9.6)."""


class _BaseUrl:
    """Stands in for a request when building absolute URLs outside one."""

    def build_absolute_uri(self, location: str) -> str:
        return settings.BACKEND_BASE_URL.rstrip("/") + location


def _audio_url(song: Song) -> str:
    try:
        url, _ = stream_url(song, _BaseUrl())
    except AudioUnavailable:
        raise SongUnavailable from None
    except StorageUnavailable as exc:
        raise media.MediaServerError("audio storage unavailable") from exc
    return url


def _host_room(room_id: int, user) -> Room:
    # of=("self",): PostgreSQL refuses FOR UPDATE on the nullable side of an outer join.
    room = (
        Room.objects.select_for_update(of=("self",))
        .select_related("current_song")
        .get(pk=room_id)
    )
    if not room.is_active:
        raise RoomClosed
    if not controls_music(room, user):
        raise NotHost
    if not media.is_configured():
        raise media.MediaServerError("MEDIA_SERVER_SECRET is not set")
    return room


def _save(room: Room, *, song: Song, playing: bool) -> None:
    room.current_song, room.is_playing = song, playing
    room.save(update_fields=["current_song", "is_playing"])
    transaction.on_commit(lambda: realtime.playback_changed(room.id, song, playing))


@transaction.atomic
def load(*, room_id: int, user, song_id) -> Room:
    """The host picks the room's song; it starts playing from the beginning."""
    room = _host_room(room_id, user)
    if not isinstance(song_id, int) or isinstance(song_id, bool):
        raise SongUnavailable
    song = Song.objects.filter(pk=song_id, is_published=True).exclude(audio_file="").first()
    if song is None:
        raise SongUnavailable
    media.send_control(room.id, {
        "action": "load",
        "url": _audio_url(song),
        "song": {"id": song.id, "title": song.title},
        "duration": song.duration_seconds or 0,  # 0: the media server measures it
        "play": True,
    })
    _save(room, song=song, playing=True)
    return room


@transaction.atomic
def play(*, room_id: int, user) -> Room:
    room = _host_room(room_id, user)
    if room.current_song is None:
        raise NothingLoaded
    media.send_control(room.id, {"action": "play", "url": _audio_url(room.current_song)})
    _save(room, song=room.current_song, playing=True)
    return room


@transaction.atomic
def pause(*, room_id: int, user) -> Room:
    room = _host_room(room_id, user)
    if room.current_song is None:
        raise NothingLoaded
    media.send_control(room.id, {"action": "pause"})
    _save(room, song=room.current_song, playing=False)
    return room


@transaction.atomic
def seek(*, room_id: int, user, position) -> Room:
    """Jump to `position` seconds. Not announced on the room socket."""
    room = _host_room(room_id, user)
    if room.current_song is None:
        raise NothingLoaded
    if not isinstance(position, int | float) or isinstance(position, bool) or position < 0:
        raise InvalidPosition
    duration = room.current_song.duration_seconds
    if duration and position > duration:
        raise InvalidPosition
    media.send_control(room.id, {
        "action": "seek",
        "position": float(position),
        "url": _audio_url(room.current_song),
    })
    return room


def play_next(*, room_id: int, user) -> Room:
    """
    Start the first song in the room queue (WBS-9.6). The host's app sends this when the
    current song ends, or the host presses "Play next". It loads the song exactly like
    `load`; if that fails (e.g. the media server is down), the song stays in the queue.
    """
    with transaction.atomic():
        room = _host_room(room_id, user)
        song = song_requests.next_in_queue(room)
        if song is not None:
            return load(room_id=room_id, user=user, song_id=song.id)
    # Raised after the commit, so songs dropped because they were unpublished stay dropped.
    raise QueueEmpty
