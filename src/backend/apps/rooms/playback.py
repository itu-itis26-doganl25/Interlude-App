"""
Room playback control (WBS-11.2, FR-32-FR-34).

The host controls playback on the room WebSocket; the consumer calls these
functions. Each one checks that the user is the room's host or a co-host (FR-34)
and that there is something to play, then sends the command to the Go media
server, which streams the audio to everyone over WebRTC. Commands that open
the audio (load, play, seek) carry a fresh stream URL, because stream URLs
expire (WBS-8.1).

Only the song and playing/paused are announced on the room socket; the
position travels on the media server's data channel (ADR 0001). If the media
server fails, nothing changes.

The media server keeps the song in memory only. If it restarts, it answers
play and seek with "nothing loaded"; Django then loads the song again where
it was (see resume_position) instead of failing. A song that can no longer be
played is dropped, so the host can choose another.
"""
from django.conf import settings
from django.db import transaction
from django.utils import timezone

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


# A song within this many seconds of its end counts as finished.
END_MARGIN_SECONDS = 2


def resume_position(room: Room) -> float:
    """Where the room's song is now, in seconds, as far as Django knows."""
    position = room.position_seconds
    if room.is_playing and room.playing_since is not None:
        position += (timezone.now() - room.playing_since).total_seconds()
    duration = room.current_song.duration_seconds if room.current_song else None
    if duration:
        position = min(position, duration)
    return max(0.0, position)


def _save(room: Room, *, song: Song | None, playing: bool, position: float) -> None:
    """Record the room's song, playing or paused, and where it is."""
    room.current_song, room.is_playing = song, playing
    room.position_seconds = position
    room.playing_since = timezone.now() if playing else None
    room.save(update_fields=["current_song", "is_playing", "position_seconds", "playing_since"])
    transaction.on_commit(lambda: realtime.playback_changed(room.id, song, playing))


def _drop(room: Room) -> Room:
    """The song can no longer be played (unpublished, or its audio is gone): forget it."""
    _save(room, song=None, playing=False, position=0)
    return room


def _playable_url(song: Song) -> str:
    if not song.is_published:
        raise SongUnavailable
    return _audio_url(song)


def _reload(room: Room, url: str, *, position: float, play: bool) -> float:
    """
    The media server forgot the room's song (it restarted): load it again at
    `position`, playing or paused, and return where it starts. A song at its
    end starts over.
    """
    song = room.current_song
    duration = song.duration_seconds or 0
    if duration and position >= duration - END_MARGIN_SECONDS:
        position = 0.0
    media.send_control(room.id, {
        "action": "load",
        "url": url,
        "song": {"id": song.id, "title": song.title},
        "duration": duration,
        "play": False,
    })
    if position > 0:
        media.send_control(room.id, {"action": "seek", "position": position})
    if play:
        media.send_control(room.id, {"action": "play"})
    return position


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
    _save(room, song=song, playing=True, position=0)
    return room


@transaction.atomic
def play(*, room_id: int, user) -> Room:
    """
    Resume the room's song. If the media server restarted and forgot it, load it
    again where it was. A song that can no longer be played is dropped (the
    returned room has no current_song).
    """
    room = _host_room(room_id, user)
    if room.current_song is None:
        raise NothingLoaded
    try:
        url = _playable_url(room.current_song)
    except SongUnavailable:
        return _drop(room)
    position = resume_position(room)
    try:
        reply = media.send_control(room.id, {"action": "play", "url": url})
        position = _reported_position(reply, position)
    except media.NothingLoaded:
        position = _reload(room, url, position=position, play=True)
    _save(room, song=room.current_song, playing=True, position=position)
    return room


@transaction.atomic
def pause(*, room_id: int, user) -> Room:
    room = _host_room(room_id, user)
    if room.current_song is None:
        raise NothingLoaded
    reply = media.send_control(room.id, {"action": "pause"})
    position = _reported_position(reply, resume_position(room))
    _save(room, song=room.current_song, playing=False, position=position)
    return room


@transaction.atomic
def seek(*, room_id: int, user, position) -> Room:
    """
    Jump to `position` seconds. Not announced on the room socket. Like play, it
    loads the song again if the media server forgot it, and drops a song that
    can no longer be played.
    """
    room = _host_room(room_id, user)
    if room.current_song is None:
        raise NothingLoaded
    if not isinstance(position, int | float) or isinstance(position, bool) or position < 0:
        raise InvalidPosition
    duration = room.current_song.duration_seconds
    if duration and position > duration:
        raise InvalidPosition
    try:
        url = _playable_url(room.current_song)
    except SongUnavailable:
        return _drop(room)
    position = float(position)
    try:
        media.send_control(room.id, {"action": "seek", "position": position, "url": url})
    except media.NothingLoaded:
        position = _reload(room, url, position=position, play=room.is_playing)
    # Not announced: only where the song is changed.
    room.position_seconds = position
    room.playing_since = timezone.now() if room.is_playing else None
    room.save(update_fields=["position_seconds", "playing_since"])
    return room


def _reported_position(reply, fallback: float) -> float:
    """
    The position in the media server's reply. A reply without a song (the media
    server restarted and has nothing loaded) does not count.
    """
    if not isinstance(reply, dict) or reply.get("song") is None:
        return fallback
    position = reply.get("position")
    if isinstance(position, int | float) and not isinstance(position, bool) and position >= 0:
        return float(position)
    return fallback


# A song that started less than this long ago (by Django's clock) cannot be the
# one that just ended: it is the next one, started by another client's message.
JUST_STARTED_SECONDS = 10


class AlreadyMovedOn(Exception):
    """`after` named a song that is not the room's song any more, or has not ended."""


def _has_ended(room: Room, song_id: int) -> bool:
    """
    May the queue move on after `song_id` ended? Every client of the host and
    co-hosts says "the song ended" (playback.next with `after`); only the first
    one may. Later ones find another song playing, or, if the same song was
    queued twice in a row, the same song only just started again.
    """
    if room.current_song_id != song_id:
        return False
    duration = room.current_song.duration_seconds or 0
    just_started = min(JUST_STARTED_SECONDS, duration / 2) if duration else JUST_STARTED_SECONDS
    return resume_position(room) >= just_started


def play_next(*, room_id: int, user, after=None) -> Room:
    """
    Start the first song in the room queue (WBS-9.6). The host or a co-host presses
    "Play next" (no `after`), or their apps send it when the current song ends, with
    `after` = the id of the song that ended: then it only moves on if that song is
    still the room's song and has ended, so several clients (web and phone, host and
    co-hosts) seeing the same end skip only one song. Raises AlreadyMovedOn if not.
    It loads the song exactly like `load`; if that fails (e.g. the media server is
    down), the song stays in the queue.
    """
    if after is not None and (not isinstance(after, int) or isinstance(after, bool)):
        raise InvalidPosition
    with transaction.atomic():
        room = _host_room(room_id, user)
        if after is not None and not _has_ended(room, after):
            raise AlreadyMovedOn
        song = song_requests.next_in_queue(room)
        if song is not None:
            return load(room_id=room_id, user=user, song_id=song.id)
    # Raised after the commit, so songs dropped because they were unpublished stay dropped.
    raise QueueEmpty
