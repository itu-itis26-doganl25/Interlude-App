"""
The room WebSocket, ws/rooms/<id>/ (WBS-10.1, FR-29, NFR-13).

Joining a room happens over REST (capacity and private rooms are checked
there, WBS-9.3); the socket only lets current participants in. While a user
has a socket open they are "online". A dropped socket marks them offline, and
if they do not come back within ROOM_RECONNECT_GRACE_SECONDS they leave the
room through services.leave_room, so the host passes on and an empty room
closes exactly as with the REST leave.

Messages are {"type": ..., "payload": {...}}; see apps/rooms/README.md.
"""
import asyncio
import json

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer
from django.conf import settings
from django.core.serializers.json import DjangoJSONEncoder
from django.db.models import Count

from . import realtime, services
from .models import Room, RoomConnection, RoomParticipant
from .serializers import RoomDetailSerializer

# Close codes (4000-4999 are free for applications).
NOT_LOGGED_IN = 4401
NOT_A_PARTICIPANT = 4403
ROOM_GONE = 4404

# Grace-period tasks outlive the consumer that started them; keep a reference
# so they are not garbage-collected before they run.
_pending_leaves: set[asyncio.Task] = set()


class RoomConsumer(AsyncWebsocketConsumer):
    room_id: int
    user = None
    group: str = ""
    finished = False  # set once this user left the room or it closed

    # ----------------------------------------------------------------------
    # Connect and disconnect
    # ----------------------------------------------------------------------
    async def connect(self):
        self.user = self.scope.get("user")
        self.room_id = int(self.scope["url_route"]["kwargs"]["room_id"])
        if self.user is None or not self.user.is_authenticated:
            return await self._refuse(NOT_LOGGED_IN)
        refusal = await self._check_access()
        if refusal:
            return await self._refuse(refusal)

        # Join the group before taking the snapshot, so no event is missed
        # between the snapshot and the first live update.
        self.group = realtime.group_name(self.room_id)
        await self.channel_layer.group_add(self.group, self.channel_name)
        await self.accept()
        first_socket = await self._add_connection()
        await self._send("room.snapshot", await self._snapshot())
        if first_socket:
            await self._tell_room("room.presence", online=True)

    async def disconnect(self, code):
        if not self.group:
            return  # refused before joining the group
        await self.channel_layer.group_discard(self.group, self.channel_name)
        still_connected = await self._remove_connection()
        if self.finished or still_connected:
            return
        await self._tell_room("room.presence", online=False)
        task = asyncio.create_task(self._leave_if_gone(settings.ROOM_RECONNECT_GRACE_SECONDS))
        _pending_leaves.add(task)
        task.add_done_callback(_pending_leaves.discard)

    async def _refuse(self, code):
        # Accept, then close: a socket refused during the handshake reaches the
        # client as a bare 1006 error, and the app could not tell why.
        await self.accept()
        await self.close(code=code)

    async def _leave_if_gone(self, grace: float):
        await asyncio.sleep(grace)
        await self._leave_unless_reconnected()

    # ----------------------------------------------------------------------
    # Messages from the client
    # ----------------------------------------------------------------------
    async def receive(self, text_data=None, bytes_data=None):
        try:
            frame = json.loads(text_data or "")
        except ValueError:
            return await self._error("bad_message", "Messages must be JSON.")
        if not isinstance(frame, dict) or not isinstance(frame.get("type"), str):
            return await self._error(
                "bad_message", 'Messages look like {"type": ..., "payload": {...}}.'
            )

        handler = self.client_messages.get(frame["type"])
        if handler is None:
            return await self._error("unknown_type", f"Unknown message type: {frame['type']}.")
        await handler(self, frame.get("payload") or {})

    async def on_ping(self, payload):
        await self._send("pong")

    async def on_leave(self, payload):
        # The room.left event that follows closes this socket.
        self.finished = True
        await database_sync_to_async(services.leave_room)(room_id=self.room_id, user=self.user)

    client_messages = {
        "ping": on_ping,
        "room.leave": on_leave,
    }

    # ----------------------------------------------------------------------
    # Events from the room group (see realtime.py)
    # ----------------------------------------------------------------------
    async def room_presence(self, event):
        if event["user"]["id"] == self.user.id:
            return  # you know whether you are online
        kind = "participant.online" if event["online"] else "participant.offline"
        await self._send(kind, {"user": event["user"]})

    async def room_joined(self, event):
        await self._send("participant.joined", {
            "user": event["user"], "joined_at": event["joined_at"], "online": False,
        })

    async def room_left(self, event):
        if event["closed"]:
            self.finished = True
            await self._send("room.closed")
            return await self.close(code=ROOM_GONE)
        if event["user"]["id"] == self.user.id:
            # You left (maybe on another device): this socket has no room any more.
            self.finished = True
            return await self.close(code=NOT_A_PARTICIPANT)
        await self._send("participant.left", {"user": event["user"]})
        if event["new_host"]:
            await self._send("host.changed", {"host": event["new_host"]})

    # ----------------------------------------------------------------------
    # Helpers
    # ----------------------------------------------------------------------
    async def _send(self, type_, payload=None):
        text = json.dumps(realtime.message(type_, payload), cls=DjangoJSONEncoder)
        await self.send(text_data=text)

    async def _error(self, code, text):
        await self._send("error", {"code": code, "message": text})

    async def _tell_room(self, type_, **fields):
        await self.channel_layer.group_send(
            self.group, {"type": type_, "user": realtime.user_ref(self.user), **fields}
        )

    @database_sync_to_async
    def _check_access(self):
        room = Room.objects.filter(pk=self.room_id, is_active=True).first()
        if room is None:
            return ROOM_GONE
        if not RoomParticipant.objects.filter(room=room, user=self.user).exists():
            return NOT_A_PARTICIPANT
        return None

    @database_sync_to_async
    def _add_connection(self) -> bool:
        """Record this socket; True if it is the user's only one in the room."""
        RoomConnection.objects.create(
            room_id=self.room_id, user=self.user, channel_name=self.channel_name
        )
        return RoomConnection.objects.filter(room_id=self.room_id, user=self.user).count() == 1

    @database_sync_to_async
    def _remove_connection(self) -> bool:
        """Forget this socket; True if the user still has another one open."""
        RoomConnection.objects.filter(channel_name=self.channel_name).delete()
        return RoomConnection.objects.filter(room_id=self.room_id, user=self.user).exists()

    @database_sync_to_async
    def _snapshot(self) -> dict:
        room = (
            Room.objects.select_related("host", "current_song")
            .prefetch_related("participants__user")
            .annotate(participant_count=Count("participants"))
            .get(pk=self.room_id)
        )
        online = set(
            RoomConnection.objects.filter(room=room).values_list("user_id", flat=True)
        )
        data = RoomDetailSerializer(room).data
        for participant in data["participants"]:
            participant["online"] = participant["user"]["id"] in online
        return data

    @database_sync_to_async
    def _leave_unless_reconnected(self):
        if RoomConnection.objects.filter(room_id=self.room_id, user=self.user).exists():
            return
        try:
            services.leave_room(room_id=self.room_id, user=self.user)
        except Room.DoesNotExist:
            pass
