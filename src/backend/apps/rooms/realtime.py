"""
Sending room events to everyone connected to a room (WBS-10.1).

Each room has one channel-layer group. Code that changes a room (the services,
the consumer) calls these helpers; every RoomConsumer in the group receives
the event and turns it into the messages its client sees. The message format
is described in apps/rooms/README.md.
"""
from asgiref.sync import async_to_sync
from channels.layers import get_channel_layer

from .serializers import RoomUserSerializer


def group_name(room_id: int) -> str:
    return f"room_{room_id}"


def user_ref(user) -> dict:
    return dict(RoomUserSerializer(user).data)


def message(type_: str, payload: dict | None = None) -> dict:
    """The envelope every message on the room socket uses."""
    return {"type": type_, "payload": payload or {}}


def send_to_room(room_id: int, event: dict) -> None:
    """Send a channel-layer event to every socket in the room (from sync code)."""
    async_to_sync(get_channel_layer().group_send)(group_name(room_id), event)


# Events. "type" is the consumer method that handles it (dots become underscores).

def participant_joined(room_id: int, participant) -> None:
    send_to_room(room_id, {
        "type": "room.joined",
        "user": user_ref(participant.user),
        "joined_at": participant.joined_at.isoformat(),
    })


def participant_left(room_id: int, user, *, new_host=None, closed=False) -> None:
    send_to_room(room_id, {
        "type": "room.left",
        "user": user_ref(user),
        "new_host": user_ref(new_host) if new_host else None,
        "closed": closed,
    })
