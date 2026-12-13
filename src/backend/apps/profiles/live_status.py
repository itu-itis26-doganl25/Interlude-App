"""
Live listening status for friends (WBS-10.3).

What someone is listening to right now, worked out from what the server
already records; nothing new is tracked:

- In a room: they have an open room socket (RoomConnection, WBS-10.1) in an
  open room whose song is playing (WBS-11.2). Rooms win over listening alone.
- Alone: their latest listening event (WBS-12.1) is a play that started less
  than the song's length (plus a margin) ago. A later skip or complete ends it.

Only friends (mutual follows) get it, and only if the person has
`show_listening_now` on. A private room is never named.
"""
from datetime import timedelta

from django.utils import timezone

from apps.analytics.models import ListeningEvent
from apps.rooms.models import RoomConnection

from .models import Follow
from .serializers import SongCardSerializer

# Songs end a bit after their length (buffering, pauses); plays this much past
# the end still count as "now".
END_MARGIN = timedelta(seconds=60)
# Length assumed for songs whose length is unknown.
UNKNOWN_LENGTH = timedelta(minutes=5)
# Plays older than this are never "now" (bounds the events query).
LOOKBACK = timedelta(hours=3)

_SONG_RELATED = ("artist", "album")


def are_friends(a, b) -> bool:
    if a.pk == b.pk:
        return False
    return (
        Follow.objects.filter(follower=a, followee=b).exists()
        and Follow.objects.filter(follower=b, followee=a).exists()
    )


def now_playing(users, request) -> dict[int, dict | None]:
    """
    `{user_id: {"song", "room"} or None}` for `users`, in a fixed number of
    queries. The caller decides who may see it (friends only).
    """
    shown = [u.pk for u in users if u.show_listening_now]
    status: dict[int, dict | None] = {u.pk: None for u in users}
    if not shown:
        return status
    context = {"request": request}

    connections = (
        RoomConnection.objects.filter(
            user_id__in=shown,
            room__is_active=True,
            room__is_playing=True,
            room__current_song__is_published=True,
        )
        .select_related("room", *(f"room__current_song__{f}" for f in _SONG_RELATED))
        .order_by("user_id", "-connected_at", "-id")
    )
    for connection in connections:
        if status[connection.user_id] is None:
            room = connection.room
            status[connection.user_id] = {
                "song": SongCardSerializer(room.current_song, context=context).data,
                "room": (
                    {"visibility": "private"}
                    if room.is_private
                    else {"visibility": "public", "id": room.id, "name": room.name}
                ),
            }

    now = timezone.now()
    alone = [pk for pk in shown if status[pk] is None]
    events = (
        ListeningEvent.objects.filter(user_id__in=alone, created_at__gte=now - LOOKBACK)
        .select_related(*(f"song__{f}" for f in _SONG_RELATED))
        .order_by("user_id", "-created_at", "-id")
    )
    latest: dict[int, ListeningEvent] = {}
    for event in events:
        latest.setdefault(event.user_id, event)
    for user_id, event in latest.items():
        song = event.song
        length = (
            timedelta(seconds=song.duration_seconds) if song.duration_seconds else UNKNOWN_LENGTH
        )
        if (
            event.event_type == ListeningEvent.EventType.PLAY
            and song.is_published
            and now - event.created_at <= length + END_MARGIN
        ):
            status[user_id] = {
                "song": SongCardSerializer(song, context=context).data,
                "room": None,
            }
    return status
