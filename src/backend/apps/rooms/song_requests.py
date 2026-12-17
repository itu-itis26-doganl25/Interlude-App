"""
Song requests and the room queue (WBS-9.6, FR-58, UC-24). Owner: C (Sudenaz); D (Kağan) reviews.

A participant requests a published catalogue song; the request is a chat message
(kind "request") so it shows up in the room chat. The host approves or rejects it;
approving adds the song to the end of the room queue (QueuedSong). Playback takes the
next song with next_in_queue (WBS-11.2). Voting was removed in plan v4.

Changes are announced once committed, like services.py (see realtime.py).
"""
from django.db import IntegrityError, transaction

from apps.catalogue.models import Song

from . import realtime
from .models import ChatMessage, QueuedSong, Room, RoomParticipant
from .services import NotHost, NotParticipant, RoomClosed

PENDING = "pending"
QUEUED = "queued"
REJECTED = "rejected"


class SongUnavailable(Exception):
    """The song does not exist or is not published."""


class AlreadyRequested(Exception):
    """This user already has a pending request for this song in this room."""


class AlreadyDecided(Exception):
    """The host already approved or rejected this request."""


def _published_song(song_id) -> Song:
    if not isinstance(song_id, int) or isinstance(song_id, bool):
        raise SongUnavailable
    song = Song.objects.filter(pk=song_id, is_published=True).first()
    if song is None:
        raise SongUnavailable
    return song


@transaction.atomic
def request_song(*, room_id: int, user, song_id) -> ChatMessage:
    """
    A participant asks for a song. Raises Room.DoesNotExist, RoomClosed,
    NotParticipant, SongUnavailable or AlreadyRequested.
    """
    room = Room.objects.get(pk=room_id)
    if not room.is_active:
        raise RoomClosed
    if not RoomParticipant.objects.filter(room=room, user=user).exists():
        raise NotParticipant
    song = _published_song(song_id)
    try:
        # The constraint rooms_one_pending_request refuses a second pending request, even
        # when two arrive at the same time. The savepoint keeps the outer transaction usable.
        with transaction.atomic():
            request = ChatMessage.objects.create(
                room=room, author=user, kind=ChatMessage.Kind.REQUEST, song=song,
                request_status=PENDING,
            )
    except IntegrityError:
        raise AlreadyRequested from None
    transaction.on_commit(lambda: realtime.chat_message(room.id, request))
    return request


@transaction.atomic
def decide_song_request(*, room_id: int, request_id, host, approve: bool) -> ChatMessage:
    """
    The host approves (song joins the queue) or rejects a pending request. Raises
    Room.DoesNotExist, RoomClosed, NotHost, ChatMessage.DoesNotExist, AlreadyDecided
    or SongUnavailable (the song was unpublished after it was requested).
    """
    room = Room.objects.select_for_update().get(pk=room_id)
    if not room.is_active:
        raise RoomClosed
    if room.host_id != host.id:
        raise NotHost
    request = ChatMessage.objects.select_related("author", "song").get(
        pk=request_id, room=room, kind=ChatMessage.Kind.REQUEST
    )
    if request.request_status != PENDING:
        raise AlreadyDecided

    if approve:
        if request.song is None or not request.song.is_published:
            raise SongUnavailable
        QueuedSong.objects.create(room=room, song=request.song, requested_by=request.author)
        request.request_status = QUEUED
    else:
        request.request_status = REJECTED
    request.save(update_fields=["request_status"])
    transaction.on_commit(lambda: realtime.song_request_updated(room.id, request))
    if approve:
        transaction.on_commit(lambda: realtime.queue_changed(room.id))
    return request


@transaction.atomic
def add_to_queue(*, room_id: int, host, song_id) -> QueuedSong:
    """
    The host adds a song to the end of the queue directly: they decide what plays,
    so they do not request it. Raises Room.DoesNotExist, RoomClosed, NotHost or
    SongUnavailable.
    """
    room = Room.objects.select_for_update().get(pk=room_id)
    if not room.is_active:
        raise RoomClosed
    if room.host_id != host.id:
        raise NotHost
    song = _published_song(song_id)
    item = QueuedSong.objects.create(room=room, song=song, requested_by=host)
    transaction.on_commit(lambda: realtime.queue_changed(room.id))
    return item


@transaction.atomic
def next_in_queue(room: Room) -> Song | None:
    """
    Take the first playable song off the room's queue; playback.play_next starts it.
    Songs that were unpublished meanwhile are dropped. None when the queue is empty.
    """
    taken, changed = None, False
    queue = (
        QueuedSong.objects.select_for_update(of=("self",))  # lock queue rows, not the songs
        .filter(room=room)
        .select_related("song")
    )
    for item in queue:
        item.delete()
        changed = True
        if item.song.is_published:
            taken = item.song
            break
    if changed:
        transaction.on_commit(lambda: realtime.queue_changed(room.id))
    return taken