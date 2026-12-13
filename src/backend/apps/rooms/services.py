"""
Room membership rules.

WBS-9.1: FR-26 create, FR-27 join, FR-28 leave.
WBS-9.3: FR-49 capacity, FR-50/FR-57 invite-only private rooms, FR-65 join approval.

The REST views and the WebSocket consumer (WBS-10.1) both call these
functions, so the rules live in one place. Everything that changes who is in
a room locks the room row first (select_for_update), so two people cannot
both take the last place or both become host.

Changes are announced to the room's open sockets once they are committed, so
a client never hears about something that was rolled back.
"""
import secrets

from django.conf import settings
from django.db import transaction
from django.utils import timezone

from . import realtime
from .models import JoinRequest, Room, RoomParticipant


class RoomClosed(Exception):
    """The room has closed; nobody can join it any more."""


class RoomPrivate(Exception):
    """A private room was joined without its invite (or with a wrong one)."""


class RoomFull(Exception):
    """The room already has ROOM_CAPACITY participants."""


class NotHost(Exception):
    """Only the room's current host can do this."""


class RoomNotPrivate(Exception):
    """Public rooms do not have invite tokens."""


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
def create_room(*, host, name: str, is_private: bool = False, auto_approve: bool = True) -> Room:
    """Create a room; its creator becomes host and first participant (FR-26, FR-50)."""
    room = Room.objects.create(
        name=name,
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
    Raises Room.DoesNotExist, RoomClosed, RoomPrivate or RoomFull.
    """
    room = Room.objects.select_for_update().get(pk=room_id)
    if not room.is_active:
        raise RoomClosed
    if RoomParticipant.objects.filter(room=room, user=user).exists():
        return room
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
    Remove `user` from the room (FR-28). If the host leaves, the participant
    who joined earliest becomes host; when nobody is left, the room closes and
    its pending join requests are dropped. Leaving a room you are not in
    changes nothing.
    """
    room = Room.objects.select_for_update().get(pk=room_id)
    deleted, _ = RoomParticipant.objects.filter(room=room, user=user).delete()

    new_host = None
    closed = False
    remaining = room.participants.select_related("user").first()
    if remaining is None:
        if room.is_active:
            _close(room)
            closed = True
    elif room.host_id == user.id:
        room.host = new_host = remaining.user
        room.save(update_fields=["host"])

    if deleted:
        transaction.on_commit(
            lambda: realtime.participant_left(room.id, user, new_host=new_host, closed=closed)
        )
    if closed:
        for request in room.join_requests.select_related("user"):
            _resolve(room, request, "room_closed")
    return room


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
