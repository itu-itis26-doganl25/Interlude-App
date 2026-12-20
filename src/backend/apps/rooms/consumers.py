"""
The room WebSocket, ws/rooms/<id>/ (WBS-10.1, FR-29, NFR-13; WBS-9.3, FR-65).

Joining a room happens over REST (capacity and private rooms are checked
there, WBS-9.3); the socket lets in current participants, plus people whose
join request is waiting for the host ("waiting" sockets: they hear only the
host's decision, and become normal room sockets when approved).

While a participant has a socket open they are "online". A dropped socket
marks them offline, and if they do not come back within
ROOM_RECONNECT_GRACE_SECONDS they leave the room through services.leave_room,
so the host passes on and an empty room closes exactly as with the REST leave.

Messages are {"type": ..., "payload": {...}}; see apps/rooms/README.md.
"""
import asyncio
import json
import time
from collections import deque

from channels.db import database_sync_to_async
from channels.generic.websocket import AsyncWebsocketConsumer
from django.conf import settings
from django.core.serializers.json import DjangoJSONEncoder
from django.db.models import Count

from . import media, playback, realtime, services, song_requests
from .models import ChatMessage, JoinRequest, QueuedSong, Room, RoomConnection, RoomParticipant
from .serializers import (
    ChatMessageSerializer,
    JoinRequestSerializer,
    RoomDetailSerializer,
    playback_state,
    queue_state,
)

RECENT_MESSAGES = 50  # chat history sent with every snapshot (WBS-10.2)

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
    group: str = ""       # the room's group, once this socket is a participant's
    user_group: str = ""  # messages for this user only
    finished = False      # set once this user left the room or it closed

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        self._sent_at = deque()  # times of this socket's recent chat messages

    # ----------------------------------------------------------------------
    # Connect and disconnect
    # ----------------------------------------------------------------------
    async def connect(self):
        self.user = self.scope.get("user")
        self.room_id = int(self.scope["url_route"]["kwargs"]["room_id"])
        if self.user is None or not self.user.is_authenticated:
            return await self._refuse(NOT_LOGGED_IN)
        refusal, waiting_for = await self._check_access()
        if refusal:
            return await self._refuse(refusal)

        self.user_group = realtime.user_group_name(self.room_id, self.user.id)
        await self.channel_layer.group_add(self.user_group, self.channel_name)
        await self.accept()
        if waiting_for is not None:
            return await self._send("join_request.pending", {"request_id": waiting_for})
        await self._enter_room()

    async def _enter_room(self):
        # Join the group before taking the snapshot, so no event is missed
        # between the snapshot and the first live update.
        self.group = realtime.group_name(self.room_id)
        await self.channel_layer.group_add(self.group, self.channel_name)
        first_socket = await self._add_connection()
        await self._send("room.snapshot", await self._snapshot())
        if first_socket:
            await self._tell_room("room.presence", online=True)

    async def disconnect(self, code):
        if self.user_group:
            await self.channel_layer.group_discard(self.user_group, self.channel_name)
        if not self.group:
            return  # refused, or still waiting for approval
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
        self._active_client_action = frame["type"]
        try:
            await handler(self, frame.get("payload") or {})
        finally:
            self._active_client_action = None

    async def on_ping(self, payload):
        await self._send("pong")

    async def on_leave(self, payload):
        # The room.left event that follows closes this socket.
        self.finished = True
        await database_sync_to_async(services.leave_room)(room_id=self.room_id, user=self.user)

    async def on_approve(self, payload):
        await self._decide(payload, approve=True)

    async def on_decline(self, payload):
        await self._decide(payload, approve=False)

    async def _decide(self, payload, *, approve):
        request_id = payload.get("request_id") if isinstance(payload, dict) else None
        if not isinstance(request_id, int) or isinstance(request_id, bool):
            return await self._error("not_found", "No such join request.")
        try:
            await database_sync_to_async(services.decide_join_request)(
                room_id=self.room_id, request_id=request_id, host=self.user, approve=approve
            )
        except services.NotHost:
            await self._error("not_host", "Only the host can do this.")
        except (JoinRequest.DoesNotExist, Room.DoesNotExist, services.RoomClosed):
            await self._error("not_found", "No such join request.")
        except services.RoomFull:
            await self._error("room_full", "The room is full.")

    # Playback (WBS-11.2): host only; see playback.py.
    async def on_load(self, payload):
        await self._playback(playback.load, song_id=_field(payload, "song_id"))

    async def on_play(self, payload):
        await self._playback(playback.play)

    async def on_pause(self, payload):
        await self._playback(playback.pause)

    async def on_seek(self, payload):
        await self._playback(playback.seek, position=_field(payload, "position"))

    async def on_next(self, payload):
        after = _field(payload, "after")
        if after is None:
            return await self._playback(playback.play_next)
        if not _is_id(after):
            return await self._error("message_invalid", "`after` is the id of the song that ended.")
        # Sent by apps when a song ends: another client may have moved on first.
        try:
            await self._playback(playback.play_next, after=after, quiet=True)
        except playback.AlreadyMovedOn:
            pass

    async def _playback(self, command, *, quiet=False, **fields):
        """quiet: an automatic command (a song ended); an empty queue is no error."""
        try:
            room = await database_sync_to_async(command)(
                room_id=self.room_id, user=self.user, **fields
            )
            if room is not None and room.current_song_id is None:
                # play or seek dropped a song that can no longer be played.
                await self._error(
                    "song_unavailable", "This song can't be played any more. Choose another."
                )
        except services.NotHost:
            await self._error("not_host", "Only the host and co-hosts control playback.")
        except playback.SongUnavailable:
            await self._error("song_unavailable", "This song can't be played in a room.")
        except playback.NothingLoaded:
            await self._error("nothing_loaded", "Choose a song first.")
        except playback.InvalidPosition:
            await self._error("message_invalid", "Seek to a position within the song.")
        except playback.QueueEmpty:
            if quiet:
                return
            await self._error("queue_empty", "No songs are waiting in the queue.")
        except media.MediaServerError:
            await self._error("media_unavailable", "Room audio is not available right now.")
        except (Room.DoesNotExist, services.RoomClosed):
            await self._error("not_found", "This room is no longer available.")

        # Song requests (WBS-9.6): see song_requests.py.
    async def on_song_request(self, payload):
        if not self.group:
            return await self._error("not_a_participant", "Join the room to request songs.")
        if self._flooding():
            return await self._error("slow_down", "You are sending messages too fast.")
        try:
            await database_sync_to_async(song_requests.request_song)(
                room_id=self.room_id, user=self.user, song_id=_field(payload, "song_id")
            )
        except song_requests.SongUnavailable:
            await self._error("song_unavailable", "This song can't be requested.")
        except song_requests.AlreadyRequested:
            await self._error("already_requested", "You already requested this song.")
        except (Room.DoesNotExist, services.RoomClosed, services.NotParticipant):
            await self._error("not_a_participant", "Join the room to request songs.")

    async def on_queue_add(self, payload):
        try:
            await database_sync_to_async(song_requests.add_to_queue)(
                room_id=self.room_id, host=self.user, song_id=_field(payload, "song_id")
            )
        except services.NotHost:
            await self._error("not_host", "Only the host and co-hosts can add songs to the queue.")
        except song_requests.SongUnavailable:
            await self._error("song_unavailable", "This song can't be added to the queue.")
        except (Room.DoesNotExist, services.RoomClosed):
            await self._error("not_found", "This room is no longer available.")

    async def on_queue_move(self, payload):
        try:
            await database_sync_to_async(song_requests.move_in_queue)(
                room_id=self.room_id, host=self.user,
                item_id=_field(payload, "item_id"), to=_field(payload, "to"),
            )
        except services.NotHost:
            await self._error("not_host", "Only the host and co-hosts can reorder the queue.")
        except song_requests.InvalidPosition:
            await self._error("message_invalid", "Give the new position as a number.")
        except QueuedSong.DoesNotExist:
            await self._error("not_found", "That song is no longer in the queue.")
        except (Room.DoesNotExist, services.RoomClosed):
            await self._error("not_found", "This room is no longer available.")

    async def on_queue_remove(self, payload):
        try:
            await database_sync_to_async(song_requests.remove_from_queue)(
                room_id=self.room_id, host=self.user, item_id=_field(payload, "item_id"),
            )
        except services.NotHost:
            await self._error(
                "not_host", "Only the host and co-hosts can remove songs from the queue."
            )
        except QueuedSong.DoesNotExist:
            await self._error("not_found", "That song is no longer in the queue.")
        except (Room.DoesNotExist, services.RoomClosed):
            await self._error("not_found", "This room is no longer available.")

    async def on_song_request_approve(self, payload):
        await self._decide_song(payload, approve=True)

    async def on_song_request_reject(self, payload):
        await self._decide_song(payload, approve=False)

    async def _decide_song(self, payload, *, approve):
        request_id = _field(payload, "request_id")
        if not isinstance(request_id, int) or isinstance(request_id, bool):
            return await self._error("not_found", "No such song request.")
        try:
            await database_sync_to_async(song_requests.decide_song_request)(
                room_id=self.room_id, request_id=request_id, host=self.user, approve=approve
            )
        except services.NotHost:
            await self._error("not_host", "Only the host and co-hosts can answer song requests.")
        except song_requests.AlreadyDecided:
            await self._error("already_decided", "This request was already answered.")
        except song_requests.SongUnavailable:
            await self._error("song_unavailable", "This song is no longer available.")
        except (ChatMessage.DoesNotExist, Room.DoesNotExist, services.RoomClosed):
            await self._error("not_found", "No such song request.")

    async def on_chat_send(self, payload):
        if not isinstance(payload, dict):
            payload = {}
        if not self.group:
            return await self._error("not_a_participant", "Join the room to chat.")
        try:
            text = services.clean_message_text(payload.get("text"))
        except services.MessageInvalid:
            return await self._error(
                "message_invalid", "Messages are 1 to 500 characters of text."
            )
        if self._flooding():
            return await self._error("slow_down", "You are sending messages too fast.")
        client_id = payload.get("client_id")
        if not isinstance(client_id, str) or len(client_id) > 64:
            client_id = None
        reply_to = payload.get("reply_to")
        if reply_to is not None and not _is_id(reply_to):
            return await self._error(*CANNOT_REPLY)
        try:
            await database_sync_to_async(services.post_message)(
                room_id=self.room_id, user=self.user, text=text,
                client_id=client_id, sender=self.channel_name, reply_to=reply_to,
            )
        except services.CannotReply:
            await self._error(*CANNOT_REPLY)
        except (Room.DoesNotExist, services.RoomClosed, services.NotParticipant):
            await self._error("not_a_participant", "Join the room to chat.")

    # Whispers (WBS-10.5, FR-61): only the two parties get them.
    async def on_whisper(self, payload):
        if not isinstance(payload, dict):
            payload = {}
        if not self.group:
            return await self._error("not_a_participant", "Join the room to chat.")
        to = payload.get("to")
        try:
            text = services.clean_message_text(payload.get("text"))
        except services.MessageInvalid:
            return await self._error(
                "message_invalid", "Messages are 1 to 500 characters of text."
            )
        if not _is_id(to):
            return await self._error("not_found", "That person is not in the room.")
        reply_to = payload.get("reply_to")
        if reply_to is not None and not _is_id(reply_to):
            return await self._error(*CANNOT_REPLY)
        if self._flooding():
            return await self._error("slow_down", "You are sending messages too fast.")
        client_id = payload.get("client_id")
        if not isinstance(client_id, str) or len(client_id) > 64:
            client_id = None
        try:
            await database_sync_to_async(services.post_whisper)(
                room_id=self.room_id, user=self.user, to=to, text=text,
                client_id=client_id, sender=self.channel_name, reply_to=reply_to,
            )
        except services.CannotReply:
            await self._error(*CANNOT_REPLY)
        except services.CannotWhisperSelf:
            await self._error("message_invalid", "You can't whisper to yourself.")
        except services.NotParticipant:
            await self._error("not_found", "That person is not in the room.")
        except (Room.DoesNotExist, services.RoomClosed):
            await self._error("not_a_participant", "Join the room to chat.")

    # Kick and ban (WBS-10.5, FR-62): host only.
    async def on_kick(self, payload):
        await self._remove(payload, ban=False)

    async def on_ban(self, payload):
        await self._remove(payload, ban=True)

    async def _remove(self, payload, *, ban):
        user_id = _field(payload, "user_id")
        if not _is_id(user_id):
            return await self._error("not_found", "That person is not in the room.")
        try:
            await database_sync_to_async(services.remove_participant)(
                room_id=self.room_id, host=self.user, user_id=user_id, ban=ban
            )
        except services.NotHost:
            await self._error("not_host", "Only the host can do this.")
        except services.CannotRemoveSelf:
            await self._error("message_invalid", "You can't remove yourself; leave instead.")
        except services.NotParticipant:
            await self._error("not_found", "That person is not in the room.")
        except (Room.DoesNotExist, services.RoomClosed):
            await self._error("not_found", "This room is no longer available.")

    # Co-hosts (host only): they control the music too.
    async def on_cohost(self, payload):
        user_id = _field(payload, "user_id")
        cohost = _field(payload, "cohost")
        if not _is_id(user_id):
            return await self._error("not_found", "That person is not in the room.")
        if not isinstance(cohost, bool):
            return await self._error("message_invalid", "Say whether they are a co-host.")
        try:
            await database_sync_to_async(services.set_cohost)(
                room_id=self.room_id, host=self.user, user_id=user_id, cohost=cohost
            )
        except services.NotHost:
            await self._error("not_host", "Only the host can choose co-hosts.")
        except services.CannotRemoveSelf:
            await self._error("message_invalid", "You are the host already.")
        except services.NotParticipant:
            await self._error("not_found", "That person is not in the room.")
        except (Room.DoesNotExist, services.RoomClosed):
            await self._error("not_found", "This room is no longer available.")

    def _flooding(self) -> bool:
        """True if this message would go over the limit; otherwise count it."""
        now = time.monotonic()
        while self._sent_at and now - self._sent_at[0] > settings.ROOM_CHAT_WINDOW_SECONDS:
            self._sent_at.popleft()
        if len(self._sent_at) >= settings.ROOM_CHAT_MAX_MESSAGES:
            return True
        self._sent_at.append(now)
        return False

    client_messages = {
        "ping": on_ping,
        "chat.send": on_chat_send,
        "chat.whisper": on_whisper,
        "participant.kick": on_kick,
        "participant.ban": on_ban,
        "participant.cohost": on_cohost,
        "room.leave": on_leave,
        "join_request.approve": on_approve,
        "join_request.decline": on_decline,
        "playback.load": on_load,
        "playback.next": on_next,
        "playback.play": on_play,
        "playback.pause": on_pause,
        "playback.seek": on_seek,
        "song_request.create": on_song_request,
        "song_request.approve": on_song_request_approve,
        "song_request.reject": on_song_request_reject,
        "queue.add": on_queue_add,
        "queue.move": on_queue_move,
        "queue.remove": on_queue_remove,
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
        reason = event.get("reason")
        if event["user"]["id"] == self.user.id:
            # You left (maybe on another device) or the host removed you
            # (WBS-10.5): this socket has no room any more.
            self.finished = True
            if reason:
                await self._send("room.removed", {"banned": reason == "banned"})
            return await self.close(code=NOT_A_PARTICIPANT)
        left = {"user": event["user"]}
        if reason:
            left["reason"] = reason
        await self._send("participant.left", left)
        if event["new_host"]:
            await self._send("host.changed", {"host": event["new_host"]})
            if event["new_host"]["id"] == self.user.id:
                # You are the host now: a fresh snapshot brings the pending requests.
                await self._send("room.snapshot", await self._snapshot())

    async def room_cohost(self, event):
        await self._send("participant.cohost", {
            "user": event["user"], "is_cohost": event["is_cohost"],
        })

    async def room_playback(self, event):
        await self._send("playback.changed", {"song": event["song"], "playing": event["playing"]})

    async def room_chat(self, event):
        message = dict(event["message"])
        if event.get("client_id") and event.get("sender") == self.channel_name:
            message["client_id"] = event["client_id"]
        await self._send("chat.message", {"message": message})

    async def room_song_request(self, event):
        await self._send("song_request.updated", {"message": event["message"]})

    async def room_queue(self, event):
        await self._send("queue.changed", {"queue": event["queue"]})

    async def room_request_created(self, event):
        if event["host_id"] == self.user.id:
            await self._send("join_request.created", {"request": event["request"]})

    async def room_request_resolved(self, event):
        if event["host_id"] == self.user.id:
            await self._send("join_request.resolved", {
                "request_id": event["request_id"], "outcome": event["outcome"],
            })

    async def room_request_decided(self, event):
        """The decision on this user's own join request (user group)."""
        if self.group:
            return  # already a participant on this socket
        request = {"request_id": event["request_id"]}
        outcome = event["outcome"]
        if outcome == "approved":
            await self._send("join_request.approved", request)
            return await self._enter_room()
        if outcome == "cancelled":
            return await self.close(code=NOT_A_PARTICIPANT)
        await self._send("join_request.declined", request)
        await self.close(code=ROOM_GONE if outcome == "room_closed" else NOT_A_PARTICIPANT)

    # ----------------------------------------------------------------------
    # Helpers
    # ----------------------------------------------------------------------
    async def _send(self, type_, payload=None):
        text = json.dumps(realtime.message(type_, payload), cls=DjangoJSONEncoder)
        await self.send(text_data=text)

    async def _error(self, code, text):
        payload = {"code": code, "message": text}
        action = getattr(self, "_active_client_action", None)
        if action is not None:
            payload["action"] = action
        await self._send("error", payload)

    async def _tell_room(self, type_, **fields):
        await self.channel_layer.group_send(
            self.group, {"type": type_, "user": realtime.user_ref(self.user), **fields}
        )

    @database_sync_to_async
    def _check_access(self):
        """(close code or None, id of this user's pending join request or None)."""
        room = Room.objects.filter(pk=self.room_id, is_active=True).first()
        if room is None:
            return ROOM_GONE, None
        if RoomParticipant.objects.filter(room=room, user=self.user).exists():
            return None, None
        request = JoinRequest.objects.filter(room=room, user=self.user).first()
        if request is not None:
            return None, request.pk
        return NOT_A_PARTICIPANT, None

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
        data = RoomDetailSerializer(room, context={"user": self.user}).data
        for participant in data["participants"]:
            participant["online"] = participant["user"]["id"] in online
        data["playback"] = playback_state(room.current_song, room.is_playing)
        data["queue"] = queue_state(room.id)
        # All pending song requests, also those older than the recent chat (WBS-9.6).
        data["pending_song_requests"] = ChatMessageSerializer(
            ChatMessage.objects.filter(
                room=room, kind=ChatMessage.Kind.REQUEST, request_status=song_requests.PENDING
            ).select_related("author", "song"),
            many=True,
        ).data
        recent = services.visible_messages(room, self.user).select_related(
            "author", "recipient", "song", "reply_to__author", "reply_to__song"
        )
        data["recent_messages"] = ChatMessageSerializer(
            reversed(recent.order_by("-id")[:RECENT_MESSAGES]), many=True
        ).data
        if room.host_id == self.user.id:
            data["pending_requests"] = JoinRequestSerializer(
                room.join_requests.select_related("user"), many=True
            ).data
        return data

    @database_sync_to_async
    def _leave_unless_reconnected(self):
        if RoomConnection.objects.filter(room_id=self.room_id, user=self.user).exists():
            return
        try:
            services.leave_room(room_id=self.room_id, user=self.user)
        except Room.DoesNotExist:
            pass


def _field(payload, name):
    return payload.get(name) if isinstance(payload, dict) else None


# The message a reply points at is gone, private, or not in this room.
CANNOT_REPLY = ("message_invalid", "You can't reply to that message.")


def _is_id(value) -> bool:
    return isinstance(value, int) and not isinstance(value, bool)
