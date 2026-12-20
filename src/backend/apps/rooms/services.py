"""
Room membership rules.

WBS-9.1: FR-26 create, FR-27 join, FR-28 leave.
WBS-9.3: FR-49 capacity, FR-50/FR-57 invite-only private rooms, FR-65 join approval.
WBS-10.2: chat messages, including system messages for joins, leaves and host changes.
WBS-10.5: whispers (FR-61) and the host's kick / ban (FR-62).

The REST views and the WebSocket consumer (WBS-10.1) both call these
functions, so the rules live in one place. Everything that changes who is in
a room locks the room row first (select_for_update), so two people cannot
both take the last place or both become host.

Changes are announced to the room's open sockets once they are committed, so
a client never hears about something that was rolled back.
"""
import logging
import secrets
import threading
import time

from django.conf import settings
from django.db import transaction
from django.db.models import Q
from django.utils import timezone

from . import media, realtime
from .models import ChatMessage, JoinRequest, Room, RoomBan, RoomParticipant

logger = logging.getLogger(__name__)


class RoomClosed(Exception):
    """The room has closed; nobody can join it any more."""


class RoomPrivate(Exception):
    """A private room was joined without its invite (or with a wrong one)."""


class RoomFull(Exception):
    """The room already has ROOM_CAPACITY participants."""


class MessageInvalid(Exception):
    """A chat message that is empty, too long or not text."""


class NotParticipant(Exception):
    """Only people in the room can do this."""


class NotHost(Exception):
    """Only the room's current host can do this."""


class RoomNotPrivate(Exception):
    """Public rooms do not have invite tokens."""


class Banned(Exception):
    """The host banned this user from the room (FR-62)."""


class CannotRemoveSelf(Exception):
    """The host tried to kick or ban themselves (they can leave instead)."""


class CannotWhisperSelf(Exception):
    """A whisper addressed to its own sender."""


def controls_music(room: Room, user) -> bool:
    """
    The host and their co-hosts control the music: playback, the queue and song
    requests. Everything else (kick, ban, join requests, the invite link,
    choosing co-hosts) stays with the host.
    """
    if room.host_id == user.id:
        return True
    return RoomParticipant.objects.filter(room=room, user=user, is_cohost=True).exists()


@transaction.atomic
def set_cohost(*, room_id: int, host, user_id: int, cohost: bool) -> None:
    """
    The host makes a participant a co-host, or takes it back. Raises
    Room.DoesNotExist, RoomClosed, NotHost, CannotRemoveSelf (the host already
    has every power) or NotParticipant.
    """
    room = Room.objects.select_for_update().get(pk=room_id)
    if not room.is_active:
        raise RoomClosed
    if room.host_id != host.id:
        raise NotHost
    if user_id == host.id:
        raise CannotRemoveSelf
    participant = (
        RoomParticipant.objects.select_related("user").filter(room=room, user_id=user_id).first()
    )
    if participant is None:
        raise NotParticipant
    if participant.is_cohost == cohost:
        return
    participant.is_cohost = cohost
    participant.save(update_fields=["is_cohost"])
    user = participant.user
    transaction.on_commit(lambda: realtime.cohost_changed(room.id, user, cohost))
    if cohost:
        _post_system(room, f"{user.username} is now a co-host")
    else:
        _post_system(room, f"{user.username} is no longer a co-host")


@transaction.atomic
def regenerate_invite_token(*, room_id: int, host) -> str:
    """Rotate the private room invitation token (WBS-9.5, FR-57)."""
    room = Room.objects.select_for_update().get(pk=room_id)

    if not room.is_active:
        raise RoomClosed

    if room.host_id != host.id:
        raise NotHost

    if not room.is_private:
        raise RoomNotPrivate

    token = secrets.token_urlsafe(16)
    room.invite_token = token
    room.save(update_fields=["invite_token"])

    return token


@transaction.atomic
def create_room(
    *, host, name: str, description: str = "", is_private: bool = False, auto_approve: bool = True,
) -> Room:
    """Create a room; its creator becomes host and first participant (FR-26, FR-50)."""
    room = Room.objects.create(
        name=name,
        description=description,
        host=host,
        is_private=is_private,
        auto_approve=auto_approve,
        invite_token=secrets.token_urlsafe(16) if is_private else None,
    )
    RoomParticipant.objects.create(room=room, user=host)
    return room


def invite_matches(room: Room, invite) -> bool:
    if not isinstance(invite, str) or not invite.isascii():
        return False

    return bool(invite and room.invite_token) and secrets.compare_digest(
        invite, room.invite_token
    )


@transaction.atomic
def join_room(*, room_id: int, user, invite: str | None = None, approved: bool = False):
    """
    Add `user` to the room (FR-27). Joining a room you are already in changes
    nothing, even if it is full or private.

    A private room needs its `invite`. If its host approves each joiner, a
    JoinRequest is created (or the existing one kept) and returned instead of
    the room. `approved=True` skips both checks: the host has said yes.

    Returns the Room, or a JoinRequest while waiting for approval.
    Raises Room.DoesNotExist, RoomClosed, Banned, RoomPrivate or RoomFull.
    """
    room = Room.objects.select_for_update().get(pk=room_id)
    if not room.is_active:
        raise RoomClosed
    if RoomParticipant.objects.filter(room=room, user=user).exists():
        return room
    if RoomBan.objects.filter(room=room, user=user).exists():
        raise Banned
    if room.is_private and not approved and not invite_matches(room, invite):
        raise RoomPrivate
    if room.participants.count() >= settings.ROOM_CAPACITY:
        raise RoomFull

    if room.is_private and not room.auto_approve and not approved:
        request, created = JoinRequest.objects.get_or_create(room=room, user=user)
        if created:
            transaction.on_commit(lambda: realtime.join_request_created(room, request))
        return request

    participant = RoomParticipant.objects.create(room=room, user=user)
    JoinRequest.objects.filter(room=room, user=user).delete()
    transaction.on_commit(lambda: realtime.participant_joined(room.id, participant))
    _post_system(room, f"{user.username} joined the room")
    return room


@transaction.atomic
def cancel_join_request(*, room_id: int, user) -> None:
    """The joiner withdraws their request. Without one, nothing changes."""
    room = Room.objects.select_for_update().get(pk=room_id)
    request = JoinRequest.objects.filter(room=room, user=user).first()
    if request is not None:
        _resolve(room, request, "cancelled")


@transaction.atomic
def decide_join_request(*, room_id: int, request_id, host, approve: bool) -> JoinRequest:
    """
    The host approves or declines a join request (FR-65). Approving adds the
    joiner, so the room must still have a place.
    Raises NotHost, JoinRequest.DoesNotExist, Room.DoesNotExist, RoomClosed or RoomFull.
    """
    room = Room.objects.select_for_update().get(pk=room_id)
    if room.host_id != host.id:
        raise NotHost
    request = JoinRequest.objects.select_related("user").get(pk=request_id, room=room)
    # Registered first so the host hears "resolved" before "participant.joined";
    # if the join fails, the whole transaction (and this message) is dropped.
    _resolve(room, request, "approved" if approve else "declined")
    if approve:
        join_room(room_id=room.id, user=request.user, approved=True)
    return request


@transaction.atomic
def leave_room(*, room_id: int, user) -> Room:
    """
    Remove `user` from the room (FR-28). If the host leaves, the co-host who
    joined earliest becomes host (or the earliest participant if there is no
    co-host); when nobody is left, the room closes and its pending join
    requests are dropped. Leaving a room you are not in
    changes nothing.
    """
    room = Room.objects.select_for_update().get(pk=room_id)
    deleted, _ = RoomParticipant.objects.filter(room=room, user=user).delete()

    new_host = None
    closed = False
    remaining = (
        room.participants.select_related("user")
        .order_by("-is_cohost", "joined_at", "id")
        .first()
    )
    if remaining is None:
        if room.is_active:
            _close(room)
            closed = True
    elif room.host_id == user.id:
        room.host = new_host = remaining.user
        room.save(update_fields=["host"])
        if remaining.is_cohost:
            remaining.is_cohost = False  # the host already has every power
            remaining.save(update_fields=["is_cohost"])

    if deleted:
        transaction.on_commit(
            lambda: realtime.participant_left(room.id, user, new_host=new_host, closed=closed)
        )
        _post_system(room, f"{user.username} left the room")
        if new_host is not None:
            _post_system(room, f"{new_host.username} is now the host")
    if closed:
        for request in room.join_requests.select_related("user"):
            _resolve(room, request, "room_closed")
    return room


@transaction.atomic
def remove_participant(*, room_id: int, host, user_id: int, ban: bool) -> None:
    """
    The host kicks (`ban=False`, they may come back) or bans (they may not) a
    participant (WBS-10.5, FR-62). Their sockets are told and closed, and the
    media server drops their audio and the media tokens they already have.
    Raises Room.DoesNotExist, RoomClosed, NotHost, CannotRemoveSelf or NotParticipant.
    """
    room = Room.objects.select_for_update().get(pk=room_id)
    if not room.is_active:
        raise RoomClosed
    if room.host_id != host.id:
        raise NotHost
    if user_id == host.id:
        raise CannotRemoveSelf
    participant = (
        RoomParticipant.objects.select_related("user").filter(room=room, user_id=user_id).first()
    )
    if participant is None:
        raise NotParticipant
    user = participant.user
    participant.delete()
    if ban:
        RoomBan.objects.get_or_create(room=room, user=user)
    reason = "banned" if ban else "kicked"
    transaction.on_commit(lambda: realtime.participant_left(room.id, user, reason=reason))
    transaction.on_commit(lambda: _cut_audio(room.id, user.id))
    _post_system(room, f"{user.username} was {'banned' if ban else 'removed'} by the host")


def _cut_audio(room_id: int, user_id: int) -> None:
    """
    Disconnect a removed user from the room's audio (WebRTC) and void their
    media tokens. Sent from a background thread and retried with back-off
    (MEDIA_REMOVE_RETRY_SECONDS), so a media server hiccup neither holds up
    the host nor leaves the user listening.
    """
    if not media.is_configured():
        return
    threading.Thread(
        target=_send_remove, args=(room_id, user_id), daemon=True,
        name=f"media-remove-{room_id}-{user_id}",
    ).start()


def _send_remove(room_id: int, user_id: int) -> None:
    command = {"action": "remove", "user": str(user_id)}
    waits = [0, *settings.MEDIA_REMOVE_RETRY_SECONDS]
    for attempt, wait in enumerate(waits, start=1):
        time.sleep(wait)
        try:
            media.send_control(room_id, command)
            return
        except media.MediaServerError as exc:
            level = logging.ERROR if attempt == len(waits) else logging.WARNING
            logger.log(
                level, "removing user %s from room %s audio failed (attempt %s of %s): %s",
                user_id, room_id, attempt, len(waits), exc,
            )


def clean_message_text(text) -> str:
    """Trim a chat message; raise MessageInvalid unless it is 1-500 characters of text."""
    if not isinstance(text, str):
        raise MessageInvalid
    text = text.strip()
    if not text or len(text) > ChatMessage.MAX_LENGTH:
        raise MessageInvalid
    return text


class CannotReply(Exception):
    """The message to reply to is not in this room, or not one this reply may quote."""


REPLYABLE_KINDS = ("text", "request", "whisper")


def _reply_target(room, user, reply_to, *, whisper_to=None):
    """
    The message a new one answers, or None when `reply_to` is None.
    Anyone can quote a message everyone sees (text or song request). A whisper
    can only be quoted in a whisper between the same two people, so a reply
    never shows a private message to anyone else (NFR-14).
    Raises CannotReply.
    """
    if reply_to is None:
        return None
    target = (
        visible_messages(room, user)
        .filter(pk=reply_to, kind__in=REPLYABLE_KINDS)
        .select_related("author")
        .first()
    )
    if target is None:
        raise CannotReply
    if target.kind == "whisper":
        pair = {target.author_id, target.recipient_id}
        if whisper_to is None or pair != {user.id, whisper_to}:
            raise CannotReply
    return target


@transaction.atomic
def post_message(*, room_id: int, user, text, client_id: str | None = None,
                 sender: str | None = None, reply_to: int | None = None) -> ChatMessage:
    """
    Post a text message to the room chat (WBS-10.2). Only participants of an
    open room can post. `client_id` and `sender` (the posting socket's channel
    name) let that socket match the saved message to its pending bubble.
    `reply_to` is the id of a message this one answers (see _reply_target).
    Raises MessageInvalid, Room.DoesNotExist, RoomClosed, NotParticipant or CannotReply.
    """
    text = clean_message_text(text)
    room = Room.objects.get(pk=room_id)
    if not room.is_active:
        raise RoomClosed
    if not RoomParticipant.objects.filter(room=room, user=user).exists():
        raise NotParticipant
    target = _reply_target(room, user, reply_to)
    message = ChatMessage.objects.create(
        room=room, author=user, kind="text", text=text, reply_to=target
    )
    transaction.on_commit(
        lambda: realtime.chat_message(room.id, message, client_id=client_id, sender=sender)
    )
    return message


@transaction.atomic
def post_whisper(*, room_id: int, user, to, text, client_id: str | None = None,
                 sender: str | None = None, reply_to: int | None = None) -> ChatMessage:
    """
    A private message to one other participant (WBS-10.5, FR-61); only the
    two of them ever see it (NFR-14).
    Raises MessageInvalid, CannotWhisperSelf, Room.DoesNotExist, RoomClosed,
    NotParticipant (the sender or the recipient is not in the room) or CannotReply.
    """
    text = clean_message_text(text)
    if to == user.id:
        raise CannotWhisperSelf
    room = Room.objects.get(pk=room_id)
    if not room.is_active:
        raise RoomClosed
    if not RoomParticipant.objects.filter(room=room, user=user).exists():
        raise NotParticipant
    recipient = RoomParticipant.objects.select_related("user").filter(room=room, user_id=to).first()
    if recipient is None:
        raise NotParticipant
    target = _reply_target(room, user, reply_to, whisper_to=recipient.user_id)
    message = ChatMessage.objects.create(
        room=room, author=user, recipient=recipient.user, kind="whisper", text=text,
        reply_to=target,
    )
    transaction.on_commit(
        lambda: realtime.whisper(room.id, message, client_id=client_id, sender=sender)
    )
    return message


def visible_messages(room: Room, user):
    """The room's chat as `user` sees it: whispers only between their two parties."""
    return ChatMessage.objects.filter(room=room).filter(
        ~Q(kind="whisper") | Q(author=user) | Q(recipient=user)
    )


def _post_system(room: Room, text: str) -> None:
    message = ChatMessage.objects.create(room=room, kind="system", text=text)
    transaction.on_commit(lambda: realtime.chat_message(room.id, message))


def _resolve(room: Room, request: JoinRequest, outcome: str) -> None:
    request_id, user, host_id = request.pk, request.user, room.host_id
    request.delete()
    transaction.on_commit(
        lambda: realtime.join_request_resolved(room.id, request_id, user, outcome, host_id)
    )


def _close(room: Room) -> None:
    room.is_active = False
    room.closed_at = timezone.now()
    room.current_song = None
    room.is_playing = False
    room.save(update_fields=["is_active", "closed_at", "current_song", "is_playing"])
