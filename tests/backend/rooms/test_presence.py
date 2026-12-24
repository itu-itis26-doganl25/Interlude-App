"""
Room WebSocket and presence tests (WBS-10.1, FR-29, NFR-13).
Written before the consumer (test-first). The protocol they check is in
apps/rooms/README.md: every message is {"type": ..., "payload": {...}}.

They drive the real ASGI app (config.asgi.application), so the origin check
and both login methods (session cookie for web, ?token= JWT for mobile) are
tested too, not only the consumer.
"""
import asyncio

import pytest
from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from django.test import Client
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.rooms import services
from apps.rooms.models import Room, RoomParticipant

# The consumer reads the database from worker threads, so each test needs
# real commits rather than the usual rolled-back transaction.
pytestmark = [pytest.mark.asyncio, pytest.mark.django_db(transaction=True)]

ORIGIN = (b"origin", b"http://testserver")
TIMEOUT = 2  # seconds to wait for a message that should arrive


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
# Helpers
# --------------------------------------------------------------------------
create_room = sync_to_async(services.create_room)
join_room = sync_to_async(services.join_room)


@sync_to_async
def session_cookie(user) -> bytes:
    client = Client()
    client.force_login(user)
    return f"sessionid={client.cookies['sessionid'].value}".encode()


def token_for(user) -> str:
    from rest_framework_simplejwt.tokens import AccessToken

    return str(AccessToken.for_user(user))


async def open_socket(room_id, *, user=None, token=None, origin=ORIGIN):
    """Open ws/rooms/<id>/. Log in with `user`'s session cookie or a JWT `token`."""
    from config.asgi import application  # imported late: it needs Django set up

    path = f"/ws/rooms/{room_id}/"
    if token is not None:
        path += f"?token={token}"
    headers = [origin] if origin else []
    if user is not None:
        headers.append((b"cookie", await session_cookie(user)))
    socket = WebsocketCommunicator(application, path, headers=headers)
    connected, close_code = await socket.connect(timeout=TIMEOUT)
    return socket, connected, close_code


async def refusal(room_id, **login) -> int:
    """
    Open a socket that the server must refuse, and return the close code.
    The server accepts the handshake and closes right away: a socket refused
    during the handshake reaches browsers as a bare 1006, without our code.
    """
    socket, connected, _ = await open_socket(room_id, **login)
    assert connected, "the handshake must succeed so the client can read the close code"
    closed = await socket.receive_output(timeout=TIMEOUT)
    assert closed["type"] == "websocket.close", closed
    return closed["code"]


async def connect(room_id, user):
    """Open a socket that must be accepted, and return it with its snapshot."""
    socket, connected, close_code = await open_socket(room_id, user=user)
    assert connected, f"refused with close code {close_code}"
    snapshot = await socket.receive_json_from(timeout=TIMEOUT)
    assert snapshot["type"] == "room.snapshot"
    return socket, snapshot["payload"]


async def next_of(socket, type_):
    """Read messages until one of `type_` arrives (skipping others)."""
    while True:
        message = await socket.receive_json_from(timeout=TIMEOUT)
        if message["type"] == type_:
            return message["payload"]


async def assert_silent(socket):
    assert await socket.receive_nothing(timeout=0.1)


def user_ref(user):
    return {"id": user.id, "username": user.username}


def person_ref(user):
    """A participant: also their name and picture, for the participant list."""
    return {**user_ref(user), "display_name": user.display_name, "avatar_url": None}


def online_of(snapshot):
    return {p["user"]["username"]: p["online"] for p in snapshot["participants"]}


@sync_to_async
def rest(user, method, url):
    client = APIClient()
    client.force_authenticate(user)
    return getattr(client, method)(url)


@sync_to_async
def is_participant(room, user) -> bool:
    return RoomParticipant.objects.filter(room=room, user=user).exists()


@sync_to_async
def reload(room) -> Room:
    return Room.objects.select_related("host").get(pk=room.pk)


# --------------------------------------------------------------------------
# Who may connect: logged-in participants of an open room
# --------------------------------------------------------------------------
class TestConnect:
    async def test_participant_connects_with_session_cookie(self, listener):
        room = await create_room(host=listener, name="Friday Night")
        socket, snapshot = await connect(room.id, listener)
        assert snapshot["id"] == room.id
        assert snapshot["name"] == "Friday Night"
        assert snapshot["host"] == user_ref(listener)
        await socket.disconnect()

    async def test_participant_connects_with_jwt_token(self, listener):
        """The mobile app cannot send headers on a WebSocket, so it passes ?token=."""
        room = await create_room(host=listener, name="Friday Night")
        socket, connected, _ = await open_socket(room.id, token=token_for(listener))
        assert connected
        assert (await socket.receive_json_from(timeout=TIMEOUT))["type"] == "room.snapshot"
        await socket.disconnect()

    async def test_anonymous_is_refused_with_4401(self, listener):
        room = await create_room(host=listener, name="Friday Night")
        assert await refusal(room.id) == 4401

    async def test_bad_token_is_refused_with_4401(self, listener):
        room = await create_room(host=listener, name="Friday Night")
        assert await refusal(room.id, token="not-a-jwt") == 4401

    async def test_non_participant_is_refused_with_4403(self, listener, stranger):
        """Joining goes through REST (capacity, private rooms); the socket only lets members in."""
        room = await create_room(host=listener, name="Friday Night")
        assert await refusal(room.id, user=stranger) == 4403

    async def test_unknown_room_is_refused_with_4404(self, listener):
        assert await refusal(999_999, user=listener) == 4404

    async def test_closed_room_is_refused_with_4404(self, listener):
        room = await create_room(host=listener, name="Friday Night")
        await sync_to_async(services.leave_room)(room_id=room.id, user=listener)
        assert await refusal(room.id, user=listener) == 4404

    async def test_other_sites_cannot_use_the_cookie(self, listener):
        """A page on another origin must not open a socket with the user's session."""
        room = await create_room(host=listener, name="Friday Night")
        _, connected, _ = await open_socket(
            room.id, user=listener, origin=(b"origin", b"http://evil.example")
        )
        assert not connected


# --------------------------------------------------------------------------
# Snapshot and presence (FR-29)
# --------------------------------------------------------------------------
class TestPresence:
    async def test_snapshot_lists_participants_in_join_order_with_online_flag(
        self, listener, friend
    ):
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        socket, snapshot = await connect(room.id, listener)
        assert [p["user"] for p in snapshot["participants"]] == [
            person_ref(listener), person_ref(friend),
        ]
        # The friend joined over REST but has no socket open yet.
        assert online_of(snapshot) == {"listener1": True, "friend1": False}
        await socket.disconnect()

    async def test_others_see_a_participant_come_online(self, listener, friend):
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        host_socket, _ = await connect(room.id, listener)

        friend_socket, snapshot = await connect(room.id, friend)
        assert online_of(snapshot) == {"listener1": True, "friend1": True}
        assert await next_of(host_socket, "participant.online") == {"user": user_ref(friend)}

        await friend_socket.disconnect()
        await host_socket.disconnect()

    async def test_others_see_a_participant_go_offline(self, listener, friend):
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        host_socket, _ = await connect(room.id, listener)
        friend_socket, _ = await connect(room.id, friend)
        await next_of(host_socket, "participant.online")

        await friend_socket.disconnect()
        assert await next_of(host_socket, "participant.offline") == {"user": user_ref(friend)}
        await host_socket.disconnect()

    async def test_second_tab_does_not_repeat_online_or_go_offline_early(
        self, listener, friend
    ):
        """A user with two sockets (web + phone) is online until the last one closes."""
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        host_socket, _ = await connect(room.id, listener)
        phone, _ = await connect(room.id, friend)
        await next_of(host_socket, "participant.online")

        web, _ = await connect(room.id, friend)
        await assert_silent(host_socket)
        await web.disconnect()
        await assert_silent(host_socket)

        await phone.disconnect()
        assert await next_of(host_socket, "participant.offline") == {"user": user_ref(friend)}
        await host_socket.disconnect()

    async def test_rooms_do_not_hear_each_other(self, listener, friend):
        room_a = await create_room(host=listener, name="A")
        room_b = await create_room(host=friend, name="B")
        socket_a, _ = await connect(room_a.id, listener)
        socket_b, _ = await connect(room_b.id, friend)
        await assert_silent(socket_a)
        await socket_b.disconnect()
        await assert_silent(socket_a)
        await socket_a.disconnect()


# --------------------------------------------------------------------------
# Keep-alive and the envelope
# --------------------------------------------------------------------------
class TestMessages:
    async def test_ping_gets_pong(self, listener):
        room = await create_room(host=listener, name="Friday Night")
        socket, _ = await connect(room.id, listener)
        await socket.send_json_to({"type": "ping", "payload": {}})
        assert await socket.receive_json_from(timeout=TIMEOUT) == {"type": "pong", "payload": {}}
        await socket.disconnect()

    @pytest.mark.parametrize("frame, code", [
        ({"type": "dance", "payload": {}}, "unknown_type"),
        ({"payload": {}}, "bad_message"),
        (["ping"], "bad_message"),
    ])
    async def test_bad_messages_get_an_error_and_keep_the_socket(self, listener, frame, code):
        room = await create_room(host=listener, name="Friday Night")
        socket, _ = await connect(room.id, listener)
        await socket.send_json_to(frame)
        error = await socket.receive_json_from(timeout=TIMEOUT)
        assert error["type"] == "error"
        assert error["payload"]["code"] == code
        # Still open: a ping is answered.
        await socket.send_json_to({"type": "ping", "payload": {}})
        assert (await socket.receive_json_from(timeout=TIMEOUT))["type"] == "pong"
        await socket.disconnect()

    async def test_invalid_json_gets_an_error(self, listener):
        room = await create_room(host=listener, name="Friday Night")
        socket, _ = await connect(room.id, listener)
        await socket.send_to(text_data="{not json")
        error = await socket.receive_json_from(timeout=TIMEOUT)
        assert error["type"] == "error"
        assert error["payload"]["code"] == "bad_message"
        assert error["payload"]["message"]
        await socket.disconnect()


# --------------------------------------------------------------------------
# Leaving: explicitly, or by not coming back (FR-28, NFR-13)
# --------------------------------------------------------------------------
class TestLeave:
    async def test_leave_message_leaves_the_room(self, listener, friend):
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        host_socket, _ = await connect(room.id, listener)
        friend_socket, _ = await connect(room.id, friend)

        await friend_socket.send_json_to({"type": "room.leave", "payload": {}})
        assert await next_of(host_socket, "participant.left") == {"user": user_ref(friend)}
        assert (await friend_socket.receive_output(timeout=TIMEOUT))["type"] == "websocket.close"
        assert not await is_participant(room, friend)
        await host_socket.disconnect()

    async def test_reconnecting_within_the_grace_period_keeps_your_place(
        self, listener, friend
    ):
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        host_socket, _ = await connect(room.id, listener)
        friend_socket, _ = await connect(room.id, friend)

        await friend_socket.disconnect()
        await next_of(host_socket, "participant.offline")
        friend_socket, snapshot = await connect(room.id, friend)  # back within 0.3 s
        assert online_of(snapshot)["friend1"] is True
        assert await next_of(host_socket, "participant.online") == {"user": user_ref(friend)}

        await asyncio.sleep(0.5)  # past the grace period
        assert await is_participant(room, friend)
        await assert_silent(host_socket)
        await friend_socket.disconnect()
        await host_socket.disconnect()

    async def test_not_coming_back_counts_as_leaving(self, listener, friend):
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        host_socket, _ = await connect(room.id, listener)
        friend_socket, _ = await connect(room.id, friend)

        await friend_socket.disconnect()
        assert await next_of(host_socket, "participant.left") == {"user": user_ref(friend)}
        assert not await is_participant(room, friend)
        await host_socket.disconnect()

    async def test_host_dropping_passes_host_to_earliest_joiner(self, listener, friend, musician):
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        await join_room(room_id=room.id, user=musician)
        host_socket, _ = await connect(room.id, listener)
        friend_socket, _ = await connect(room.id, friend)

        await host_socket.disconnect()
        assert await next_of(friend_socket, "host.changed") == {"host": user_ref(friend)}
        assert (await reload(room)).host_id == friend.id
        await friend_socket.disconnect()

    async def test_last_one_out_closes_the_room(self, listener):
        room = await create_room(host=listener, name="Friday Night")
        socket, _ = await connect(room.id, listener)
        await socket.disconnect()
        await asyncio.sleep(0.5)
        assert not (await reload(room)).is_active


# --------------------------------------------------------------------------
# The REST API and the socket emit the same events
# --------------------------------------------------------------------------
class TestRestBroadcasts:
    async def test_rest_join_is_announced(self, listener, friend):
        room = await create_room(host=listener, name="Friday Night")
        host_socket, _ = await connect(room.id, listener)

        response = await rest(friend, "post", f"/api/rooms/{room.id}/join/")
        assert response.status_code == 200
        joined = await next_of(host_socket, "participant.joined")
        assert joined["user"] == person_ref(friend)
        assert joined["online"] is False
        await host_socket.disconnect()

    async def test_joining_again_is_not_announced_again(self, listener, friend):
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        host_socket, _ = await connect(room.id, listener)
        await rest(friend, "post", f"/api/rooms/{room.id}/join/")
        await assert_silent(host_socket)
        await host_socket.disconnect()

    async def test_rest_leave_by_host_is_announced_with_new_host(self, listener, friend):
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        friend_socket, _ = await connect(room.id, friend)

        response = await rest(listener, "post", f"/api/rooms/{room.id}/leave/")
        assert response.status_code == 204
        assert await next_of(friend_socket, "participant.left") == {"user": user_ref(listener)}
        assert await next_of(friend_socket, "host.changed") == {"host": user_ref(friend)}
        await friend_socket.disconnect()

    async def test_rest_leave_closes_the_leavers_sockets(self, listener, friend):
        """Leaving on one device must not leave a live socket behind on another."""
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        friend_socket, _ = await connect(room.id, friend)

        await rest(friend, "post", f"/api/rooms/{room.id}/leave/")
        closed = await friend_socket.receive_output(timeout=TIMEOUT)
        while closed["type"] != "websocket.close":
            closed = await friend_socket.receive_output(timeout=TIMEOUT)
        assert closed["code"] == 4403

    async def test_room_closed_is_sent_before_sockets_close(self, listener):
        """If the last participant leaves over REST while another tab is open."""
        room = await create_room(host=listener, name="Friday Night")
        socket, _ = await connect(room.id, listener)
        await rest(listener, "post", f"/api/rooms/{room.id}/leave/")
        assert await next_of(socket, "room.closed") == {}
