"""
Join requests over the room WebSocket (WBS-9.3, FR-65).
Written before the code (test-first). The REST side is in test_access.py.

In a private room with auto-approve off, a join creates a request instead.
The joiner opens the room socket and waits; the host sees the request and
approves or declines it on their socket. Approval turns the waiting socket
into a normal room socket (the room snapshot follows).
"""
import pytest
from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from django.test import Client
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.rooms import services
from apps.rooms.models import JoinRequest, RoomParticipant

pytestmark = [pytest.mark.asyncio, pytest.mark.django_db(transaction=True)]

ORIGIN = (b"origin", b"http://testserver")
TIMEOUT = 2


@pytest.fixture(autouse=True)
def realtime_settings(settings):
    settings.ALLOWED_HOSTS = ["testserver"]
    settings.CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}
    settings.ROOM_RECONNECT_GRACE_SECONDS = 0.3


@pytest.fixture
def friend(db):
    return User.objects.create_user("friend1", "friend1@example.com", "pw-123456!")


@pytest.fixture
def stranger(db):
    return User.objects.create_user("stranger1", "stranger1@example.com", "pw-123456!")


# --------------------------------------------------------------------------
# Helpers (same shape as test_presence.py)
# --------------------------------------------------------------------------
@sync_to_async
def session_cookie(user) -> bytes:
    client = Client()
    client.force_login(user)
    return f"sessionid={client.cookies['sessionid'].value}".encode()


async def open_socket(room_id, user):
    from config.asgi import application

    socket = WebsocketCommunicator(
        application, f"/ws/rooms/{room_id}/",
        headers=[ORIGIN, (b"cookie", await session_cookie(user))],
    )
    connected, _ = await socket.connect(timeout=TIMEOUT)
    assert connected
    return socket


async def first_message(socket):
    return await socket.receive_json_from(timeout=TIMEOUT)


async def next_of(socket, type_):
    while True:
        message = await socket.receive_json_from(timeout=TIMEOUT)
        if message["type"] == type_:
            return message["payload"]


async def closed_with(socket):
    while True:
        output = await socket.receive_output(timeout=TIMEOUT)
        if output["type"] == "websocket.close":
            return output["code"]


async def send(socket, type_, **payload):
    await socket.send_json_to({"type": type_, "payload": payload})


def user_ref(user):
    return {"id": user.id, "username": user.username}


def person_ref(user):
    """A participant: also their name and picture, for the participant list."""
    return {**user_ref(user), "display_name": user.display_name, "avatar_url": None}


@sync_to_async
def private_room(host, *, auto_approve=False):
    return services.create_room(
        host=host, name="Secret", is_private=True, auto_approve=auto_approve
    )


@sync_to_async
def ask_to_join(room, user) -> int:
    client = APIClient()
    client.force_authenticate(user)
    response = client.post(
        f"/api/rooms/{room.id}/join/", {"invite": room.invite_token}, format="json"
    )
    assert response.status_code == 202, response.data
    return response.json()["request_id"]


@sync_to_async
def cancel_request(room, user):
    client = APIClient()
    client.force_authenticate(user)
    assert client.delete(f"/api/rooms/{room.id}/join/").status_code == 204


@sync_to_async
def add_people(room, count):
    for n in range(count):
        user = User.objects.create_user(f"user{n}", f"user{n}@example.com", "pw-123456!")
        services.join_room(room_id=room.id, user=user, approved=True)


@sync_to_async
def is_participant(room, user):
    return RoomParticipant.objects.filter(room=room, user=user).exists()


@sync_to_async
def pending_count():
    return JoinRequest.objects.count()


async def host_and_waiting_joiner(listener, friend):
    """A private room with auto-approve off; the host is connected and friend waits."""
    room = await private_room(listener)
    host = await open_socket(room.id, listener)
    await next_of(host, "room.snapshot")
    request_id = await ask_to_join(room, friend)
    created = await next_of(host, "join_request.created")
    joiner = await open_socket(room.id, friend)
    waiting = await first_message(joiner)
    assert waiting == {"type": "join_request.pending", "payload": {"request_id": request_id}}
    return room, host, joiner, created["request"]


# --------------------------------------------------------------------------
# The host sees requests
# --------------------------------------------------------------------------
class TestHostSeesRequests:
    async def test_host_is_told_about_a_new_request(self, listener, friend):
        room = await private_room(listener)
        host = await open_socket(room.id, listener)
        await next_of(host, "room.snapshot")

        request_id = await ask_to_join(room, friend)
        created = await next_of(host, "join_request.created")
        assert created["request"]["id"] == request_id
        assert created["request"]["user"] == user_ref(friend)
        assert "created_at" in created["request"]
        await host.disconnect()

    async def test_host_snapshot_lists_pending_requests(self, listener, friend):
        room = await private_room(listener)
        request_id = await ask_to_join(room, friend)
        host = await open_socket(room.id, listener)
        snapshot = await next_of(host, "room.snapshot")
        assert [r["id"] for r in snapshot["pending_requests"]] == [request_id]
        await host.disconnect()

    async def test_other_participants_do_not_see_requests(self, listener, friend, musician):
        room = await private_room(listener)
        await sync_to_async(services.join_room)(room_id=room.id, user=musician, approved=True)
        member = await open_socket(room.id, musician)
        snapshot = await next_of(member, "room.snapshot")
        assert "pending_requests" not in snapshot

        await ask_to_join(room, friend)
        assert await member.receive_nothing(timeout=0.2)
        await member.disconnect()


# --------------------------------------------------------------------------
# The joiner waits on the room socket
# --------------------------------------------------------------------------
class TestWaiting:
    async def test_waiting_joiner_gets_pending_not_the_room(self, listener, friend):
        room, host, joiner, _ = await host_and_waiting_joiner(listener, friend)
        assert await joiner.receive_nothing(timeout=0.2)  # no snapshot, no room events
        await joiner.disconnect()
        await host.disconnect()

    async def test_waiting_joiner_is_not_shown_online(self, listener, friend):
        room, host, joiner, _ = await host_and_waiting_joiner(listener, friend)
        assert await host.receive_nothing(timeout=0.2)
        await joiner.disconnect()
        await host.disconnect()

    async def test_people_without_a_request_are_still_refused(self, listener, stranger):
        room = await private_room(listener)
        socket = await open_socket(room.id, stranger)
        assert await closed_with(socket) == 4403

    async def test_cancelling_tells_the_host_and_closes_the_waiting_socket(
        self, listener, friend
    ):
        room, host, joiner, request = await host_and_waiting_joiner(listener, friend)
        await cancel_request(room, friend)
        resolved = await next_of(host, "join_request.resolved")
        assert resolved == {"request_id": request["id"], "outcome": "cancelled"}
        assert await closed_with(joiner) == 4403
        await host.disconnect()


# --------------------------------------------------------------------------
# The host decides
# --------------------------------------------------------------------------
class TestDecision:
    async def test_approving_lets_the_joiner_in_on_the_same_socket(self, listener, friend):
        room, host, joiner, request = await host_and_waiting_joiner(listener, friend)

        await send(host, "join_request.approve", request_id=request["id"])
        assert await next_of(joiner, "join_request.approved") == {"request_id": request["id"]}
        snapshot = await next_of(joiner, "room.snapshot")
        assert [p["user"]["username"] for p in snapshot["participants"]] == [
            "listener1", "friend1",
        ]
        assert await is_participant(room, friend)

        assert await next_of(host, "join_request.resolved") == {
            "request_id": request["id"], "outcome": "approved",
        }
        assert (await next_of(host, "participant.joined"))["user"] == person_ref(friend)
        assert await next_of(host, "participant.online") == {"user": user_ref(friend)}
        assert await pending_count() == 0
        await joiner.disconnect()
        await host.disconnect()

    async def test_declining_closes_the_waiting_socket(self, listener, friend):
        room, host, joiner, request = await host_and_waiting_joiner(listener, friend)

        await send(host, "join_request.decline", request_id=request["id"])
        assert await next_of(joiner, "join_request.declined") == {"request_id": request["id"]}
        assert await closed_with(joiner) == 4403
        assert await next_of(host, "join_request.resolved") == {
            "request_id": request["id"], "outcome": "declined",
        }
        assert not await is_participant(room, friend)
        assert await pending_count() == 0
        await host.disconnect()

    async def test_approval_works_while_the_joiner_is_offline(self, listener, friend):
        """The joiner may have closed the app; they are in when they come back."""
        room = await private_room(listener)
        host = await open_socket(room.id, listener)
        await next_of(host, "room.snapshot")
        await ask_to_join(room, friend)
        request = (await next_of(host, "join_request.created"))["request"]

        await send(host, "join_request.approve", request_id=request["id"])
        await next_of(host, "join_request.resolved")
        assert await is_participant(room, friend)
        joiner = await open_socket(room.id, friend)
        assert (await first_message(joiner))["type"] == "room.snapshot"
        await joiner.disconnect()
        await host.disconnect()

    async def test_only_the_host_decides(self, listener, friend, musician):
        room, host, joiner, request = await host_and_waiting_joiner(listener, friend)
        await sync_to_async(services.join_room)(room_id=room.id, user=musician, approved=True)
        member = await open_socket(room.id, musician)
        await next_of(member, "room.snapshot")

        await send(member, "join_request.approve", request_id=request["id"])
        error = await next_of(member, "error")
        assert error["code"] == "not_host"
        assert not await is_participant(room, friend)
        await member.disconnect()
        await joiner.disconnect()
        await host.disconnect()

    async def test_approving_into_a_full_room_fails_and_keeps_the_request(
        self, listener, friend
    ):
        room, host, joiner, request = await host_and_waiting_joiner(listener, friend)
        await add_people(room, 9)

        await send(host, "join_request.approve", request_id=request["id"])
        error = await next_of(host, "error")
        assert error["code"] == "room_full"
        assert not await is_participant(room, friend)
        assert await pending_count() == 1
        await joiner.disconnect()
        await host.disconnect()

    @pytest.mark.parametrize("request_id", [999_999, "abc", None])
    async def test_unknown_request_gets_an_error(self, listener, request_id):
        room = await private_room(listener)
        host = await open_socket(room.id, listener)
        await next_of(host, "room.snapshot")
        await send(host, "join_request.approve", request_id=request_id)
        assert (await next_of(host, "error"))["code"] == "not_found"
        await host.disconnect()


# --------------------------------------------------------------------------
# Requests outlive a host change, not the room
# --------------------------------------------------------------------------
class TestHostChanges:
    async def test_new_host_gets_a_snapshot_with_the_pending_requests(
        self, listener, friend, musician
    ):
        room = await private_room(listener)
        await sync_to_async(services.join_room)(room_id=room.id, user=musician, approved=True)
        request_id = await ask_to_join(room, friend)
        member = await open_socket(room.id, musician)
        await next_of(member, "room.snapshot")

        await sync_to_async(services.leave_room)(room_id=room.id, user=listener)
        await next_of(member, "host.changed")
        snapshot = await next_of(member, "room.snapshot")
        assert [r["id"] for r in snapshot["pending_requests"]] == [request_id]
        await member.disconnect()

    async def test_closing_the_room_declines_waiting_joiners(self, listener, friend):
        room, host, joiner, request = await host_and_waiting_joiner(listener, friend)
        await host.disconnect()  # the only participant; the room closes after the grace period
        assert await next_of(joiner, "join_request.declined") == {"request_id": request["id"]}
        assert await closed_with(joiner) == 4404
