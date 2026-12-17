"""
Sending room events to the people connected to a room (WBS-10.1, WBS-9.3).

Each room has one channel-layer group for its participants' sockets, and each
user has a group per room for messages meant only for them (e.g. a decision
on their join request, while they are not a participant yet). Code that
changes a room (the services, the consumer) calls these helpers; the
RoomConsumer turns each event into the messages its client sees. The message
format is described in apps/rooms/README.md.
"""
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

from .serializers import (
    ChatMessageSerializer,
    JoinRequestSerializer,
    ParticipantUserSerializer,
    RoomUserSerializer,
    playback_state,
    queue_state,
)


def group_name(room_id: int) -> str:
    return f"room_{room_id}"


def user_group_name(room_id: int, user_id: int) -> str:
    return f"room_{room_id}_user_{user_id}"


def user_ref(user) -> dict:
    return dict(RoomUserSerializer(user).data)


def message(type_: str, payload: dict | None = None) -> dict:
    """The envelope every message on the room socket uses."""
    return {"type": type_, "payload": payload or {}}


def _send(group: str, event: dict) -> None:
    """Send a channel-layer event to a group (from sync code)."""
    async_to_sync(get_channel_layer().group_send)(group, event)


# Events. "type" is the consumer method that handles it (dots become underscores).

def participant_joined(room_id: int, participant) -> None:
    _send(group_name(room_id), {
        "type": "room.joined",
        # Like the participant list: with their name and picture.
        "user": dict(ParticipantUserSerializer(participant.user).data),
        "joined_at": participant.joined_at.isoformat(),
    })


def participant_left(room_id: int, user, *, new_host=None, closed=False, reason=None) -> None:
    """reason: None when they left, "kicked" or "banned" when the host removed them."""
    _send(group_name(room_id), {
        "type": "room.left",
        "user": user_ref(user),
        "new_host": user_ref(new_host) if new_host else None,
        "closed": closed,
        "reason": reason,
    })


def cohost_changed(room_id: int, user, is_cohost: bool) -> None:
    """The host made someone a co-host, or took it back."""
    _send(group_name(room_id), {
        "type": "room.cohost",
        "user": user_ref(user),
        "is_cohost": is_cohost,
    })


def join_request_created(room, request) -> None:
    """Tell the host (only) that someone is waiting."""
    _send(group_name(room.id), {
        "type": "room.request_created",
        "host_id": room.host_id,
        "request": dict(JoinRequestSerializer(request).data),
    })


def join_request_resolved(room_id: int, request_id: int, user, outcome: str, host_id) -> None:
    """
    outcome: approved, declined, cancelled or room_closed. The host's list
    drops the request; the joiner's waiting socket gets the decision.
    """
    if outcome != "room_closed":
        _send(group_name(room_id), {
            "type": "room.request_resolved",
            "host_id": host_id,
            "request_id": request_id,
            "outcome": outcome,
        })
    _send(user_group_name(room_id, user.id), {
        "type": "room.request_decided",
        "request_id": request_id,
        "outcome": outcome,
    })


def playback_changed(room_id: int, song, playing: bool) -> None:
    """The host loaded a song, or played or paused it (WBS-11.2)."""
    _send(group_name(room_id), {"type": "room.playback", **playback_state(song, playing)})


def chat_message(room_id: int, message, *, client_id=None, sender=None) -> None:
    """A new chat message for everyone in the room (WBS-10.2)."""
    _send(group_name(room_id), {
        "type": "room.chat",
        "message": dict(ChatMessageSerializer(message).data),
        "client_id": client_id,
        "sender": sender,
    })


def whisper(room_id: int, message, *, client_id=None, sender=None) -> None:
    """A whisper (WBS-10.5): only its author's and recipient's sockets get it."""
    event = {
        "type": "room.chat",
        "message": dict(ChatMessageSerializer(message).data),
        "client_id": client_id,
        "sender": sender,
    }
    for user_id in (message.author_id, message.recipient_id):
        _send(user_group_name(room_id, user_id), event)


def song_request_updated(room_id: int, request) -> None:
    """The host approved or rejected a song request (WBS-9.6)."""
    _send(group_name(room_id), {
        "type": "room.song_request",
        "message": dict(ChatMessageSerializer(request).data),
    })


def queue_changed(room_id: int) -> None:
    """The room queue changed (WBS-9.6); everyone gets the whole queue."""
    _send(group_name(room_id), {"type": "room.queue", "queue": queue_state(room_id)})