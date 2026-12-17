"""
Kick and ban (WBS-10.5, FR-62): the host removes a participant from the room.
A kicked user may join again; a banned one may not. Written before the code
(test-first).

Protocol: the host sends participant.kick or participant.ban {user_id}. The
removed user's sockets get room.removed {banned} and close with 4403; everyone
else gets participant.left {user, reason: "kicked" | "banned"}.
"""
import asyncio
import threading

import pytest
from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from django.test import Client
from django.urls import reverse
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.rooms import media, services
from apps.rooms.models import ChatMessage, JoinRequest, RoomBan, RoomParticipant

pytestmark = [pytest.mark.asyncio, pytest.mark.django_db(transaction=True)]

ORIGIN = (b"origin", b"http://testserver")
TIMEOUT = 2
NOT_A_PARTICIPANT = 4403


@pytest.fixture(autouse=True)
def realtime_settings(settings):
    settings.ALLOWED_HOSTS = ["testserver"]
    settings.CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}
    settings.ROOM_RECONNECT_GRACE_SECONDS = 0.3


def _user(name):
    return User.objects.create_user(name, f"{name}@example.com", "pw-123456!")


@pytest.fixture
def go(monkeypatch, settings):
    """Stands in for the Go media server; records every command sent to it."""
    settings.MEDIA_SERVER_URL = "http://media.test"
    settings.MEDIA_SERVER_SECRET = "s" * 40
    settings.MEDIA_REMOVE_RETRY_SECONDS = (0.01, 0.01, 0.01)

    class FakeMediaServer:
        def __init__(self):
            self.calls = []
            self.attempts = 0
            self.down = False
            self.fail_first = 0  # refuse this many attempts, then work

        def send_control(self, room_id, command):
            self.attempts += 1
            if self.down or self.attempts <= self.fail_first:
                raise media.MediaServerError("connection refused")
            self.calls.append((room_id, command))
            return {}

        async def wait_for(self, attempts):
            """The removal is sent from a background thread: wait for it."""
            for _ in range(200):
                if self.attempts >= attempts:
                    return
                await asyncio.sleep(0.01)
            raise AssertionError(f"{self.attempts} attempts, expected {attempts}")

    fake = FakeMediaServer()
    monkeypatch.setattr(media, "send_control", fake.send_control)
    yield fake
    # Let removal threads finish here, or a late retry would reach the next
    # test's media server.
    for thread in threading.enumerate():
        if thread.name.startswith("media-remove-"):
            thread.join(timeout=5)


@pytest.fixture
def friend(db):
    return _user("friend1")


@pytest.fixture
def spammer(db):
    return _user("spammer1")


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
create_room = sync_to_async(services.create_room)
join_room = sync_to_async(services.join_room)
leave_room = sync_to_async(services.leave_room)
remove_participant = sync_to_async(services.remove_participant)


@sync_to_async
def session_cookie(user) -> bytes:
    client = Client()
    client.force_login(user)
    return f"sessionid={client.cookies['sessionid'].value}".encode()


async def connect(room_id, user):
    from config.asgi import application

    socket = WebsocketCommunicator(
        application, f"/ws/rooms/{room_id}/",
        headers=[ORIGIN, (b"cookie", await session_cookie(user))],
    )
    connected, _ = await socket.connect(timeout=TIMEOUT)
    assert connected
    return socket, await socket.receive_json_from(timeout=TIMEOUT)


async def next_of(socket, type_):
    while True:
        message = await socket.receive_json_from(timeout=TIMEOUT)
        if message["type"] == type_:
            return message["payload"]


async def drain(socket):
    while not await socket.receive_nothing(timeout=0.2):
        await socket.receive_json_from(timeout=TIMEOUT)


async def closed_with(socket):
    """Read until the socket closes; return the close code."""
    while True:
        output = await socket.receive_output(timeout=TIMEOUT)
        if output["type"] == "websocket.close":
            return output.get("code")


async def send(socket, type_, **payload):
    await socket.send_json_to({"type": type_, "payload": payload})


def user_ref(user):
    return {"id": user.id, "username": user.username}


@sync_to_async
def is_participant(room, user):
    return RoomParticipant.objects.filter(room=room, user=user).exists()


@sync_to_async
def is_banned(room, user):
    return RoomBan.objects.filter(room=room, user=user).exists()


@sync_to_async
def system_texts(room):
    return list(
        ChatMessage.objects.filter(room=room, kind="system").order_by("id")
        .values_list("text", flat=True)
    )


@sync_to_async
def rest_join(user, room_id, body=None):
    client = APIClient()
    client.force_authenticate(user)
    return client.post(reverse("rooms:room-join", args=[room_id]), body or {}, format="json")


def error_code(response):
    return response.json()["error"]["code"]


async def room_with(listener, *guests, **room_options):
    """A room hosted by listener with guests in it, everyone connected and quiet."""
    room = await create_room(host=listener, name="Friday Night", **room_options)
    for guest in guests:
        await join_room(room_id=room.id, user=guest, approved=True)
    sockets = [(await connect(room.id, user))[0] for user in (listener, *guests)]
    for socket in sockets:
        await drain(socket)
    return room, sockets


async def close_all(*sockets):
    for socket in sockets:
        await socket.disconnect()


# --------------------------------------------------------------------------
# Kick
# --------------------------------------------------------------------------
class TestKick:
    async def test_the_user_is_removed_and_told(self, listener, friend, spammer):
        room, (host, guest, bad) = await room_with(listener, friend, spammer)

        await send(host, "participant.kick", user_id=spammer.id)
        assert await next_of(bad, "room.removed") == {"banned": False}
        assert await closed_with(bad) == NOT_A_PARTICIPANT
        assert not await is_participant(room, spammer)
        assert not await is_banned(room, spammer)
        await close_all(host, guest)

    async def test_everyone_else_sees_them_leave(self, listener, friend, spammer):
        room, (host, guest, bad) = await room_with(listener, friend, spammer)

        await send(host, "participant.kick", user_id=spammer.id)
        for socket in (host, guest):
            left = await next_of(socket, "participant.left")
            assert left == {"user": user_ref(spammer), "reason": "kicked"}
        await close_all(host, guest, bad)

    async def test_a_system_message_says_so(self, listener, friend, spammer):
        room, (host, guest, bad) = await room_with(listener, friend, spammer)

        await send(host, "participant.kick", user_id=spammer.id)
        message = (await next_of(guest, "chat.message"))["message"]
        assert message["kind"] == "system"
        assert message["text"] == "spammer1 was removed by the host"
        assert (await system_texts(room))[-1] == "spammer1 was removed by the host"
        await close_all(host, guest, bad)

    async def test_all_their_sockets_close(self, listener, friend, spammer):
        room, (host, guest, bad) = await room_with(listener, friend, spammer)
        phone, _ = await connect(room.id, spammer)
        await drain(phone)

        await send(host, "participant.kick", user_id=spammer.id)
        for socket in (bad, phone):
            assert await closed_with(socket) == NOT_A_PARTICIPANT
        await close_all(host, guest)

    async def test_a_kicked_user_may_join_again(self, listener, spammer):
        room, (host, bad) = await room_with(listener, spammer)

        await send(host, "participant.kick", user_id=spammer.id)
        await closed_with(bad)
        response = await rest_join(spammer, room.id)
        assert response.status_code == 200
        assert await is_participant(room, spammer)
        await close_all(host)

    async def test_others_keep_their_place(self, listener, friend, spammer):
        room, (host, guest, bad) = await room_with(listener, friend, spammer)

        await send(host, "participant.kick", user_id=spammer.id)
        await closed_with(bad)
        assert await is_participant(room, listener)
        assert await is_participant(room, friend)
        await close_all(host, guest)


# --------------------------------------------------------------------------
# Ban
# --------------------------------------------------------------------------
class TestBan:
    async def test_the_user_is_removed_and_banned(self, listener, friend, spammer):
        room, (host, guest, bad) = await room_with(listener, friend, spammer)

        await send(host, "participant.ban", user_id=spammer.id)
        assert await next_of(bad, "room.removed") == {"banned": True}
        assert await closed_with(bad) == NOT_A_PARTICIPANT
        left = await next_of(guest, "participant.left")
        assert left == {"user": user_ref(spammer), "reason": "banned"}
        assert not await is_participant(room, spammer)
        assert await is_banned(room, spammer)
        await close_all(host, guest)

    async def test_a_system_message_says_so(self, listener, friend, spammer):
        room, (host, guest, bad) = await room_with(listener, friend, spammer)

        await send(host, "participant.ban", user_id=spammer.id)
        message = (await next_of(guest, "chat.message"))["message"]
        assert message["text"] == "spammer1 was banned by the host"
        await close_all(host, guest, bad)

    async def test_a_banned_user_cannot_join_again(self, listener, spammer):
        room, (host, bad) = await room_with(listener, spammer)

        await send(host, "participant.ban", user_id=spammer.id)
        await closed_with(bad)
        response = await rest_join(spammer, room.id)
        assert response.status_code == 403
        assert error_code(response) == "room_banned"
        assert not await is_participant(room, spammer)
        await close_all(host)

    async def test_not_even_with_the_invite(self, listener, spammer):
        room, (host, bad) = await room_with(listener, spammer, is_private=True)

        await send(host, "participant.ban", user_id=spammer.id)
        await closed_with(bad)
        response = await rest_join(spammer, room.id, {"invite": room.invite_token})
        assert response.status_code == 403
        assert error_code(response) == "room_banned"
        await close_all(host)

    async def test_nor_by_asking_the_host(self, listener, spammer):
        """A room with approval on: a banned user gets no join request either."""
        room, (host, bad) = await room_with(
            listener, spammer, is_private=True, auto_approve=False
        )

        await send(host, "participant.ban", user_id=spammer.id)
        await closed_with(bad)
        response = await rest_join(spammer, room.id, {"invite": room.invite_token})
        assert error_code(response) == "room_banned"
        assert not await sync_to_async(JoinRequest.objects.filter(room=room).exists)()
        await close_all(host)

    async def test_the_ban_is_for_this_room_only(self, listener, spammer):
        room, (host, bad) = await room_with(listener, spammer)
        await send(host, "participant.ban", user_id=spammer.id)
        await closed_with(bad)

        other = await create_room(host=listener, name="Another room")
        response = await rest_join(spammer, other.id)
        assert response.status_code == 200
        await close_all(host)

    async def test_the_ban_holds_after_the_host_changes(self, listener, friend, spammer):
        room, (host, guest, bad) = await room_with(listener, friend, spammer)
        await send(host, "participant.ban", user_id=spammer.id)
        await closed_with(bad)
        await host.disconnect()
        await leave_room(room_id=room.id, user=listener)  # friend is host now

        response = await rest_join(spammer, room.id)
        assert error_code(response) == "room_banned"
        await close_all(guest)


# --------------------------------------------------------------------------
# Refused
# --------------------------------------------------------------------------
class TestRefused:
    @pytest.mark.parametrize("command", ["participant.kick", "participant.ban"])
    async def test_only_the_host_can(self, listener, friend, spammer, command):
        room, (host, guest, bad) = await room_with(listener, friend, spammer)

        await send(guest, command, user_id=spammer.id)
        assert (await next_of(guest, "error"))["code"] == "not_host"
        assert await is_participant(room, spammer)
        await close_all(host, guest, bad)

    @pytest.mark.parametrize("command", ["participant.kick", "participant.ban"])
    async def test_not_yourself(self, listener, friend, command):
        room, (host, guest) = await room_with(listener, friend)

        await send(host, command, user_id=listener.id)
        assert (await next_of(host, "error"))["code"] == "message_invalid"
        assert await is_participant(room, listener)
        await close_all(host, guest)

    @pytest.mark.parametrize("command", ["participant.kick", "participant.ban"])
    async def test_someone_not_in_the_room(self, listener, friend, spammer, command):
        room, (host, guest) = await room_with(listener, friend)

        await send(host, command, user_id=spammer.id)
        assert (await next_of(host, "error"))["code"] == "not_found"
        assert not await is_banned(room, spammer)
        await close_all(host, guest)

    @pytest.mark.parametrize("user_id", [None, "3", True, 2.5, 999999])
    async def test_a_bad_user_id(self, listener, friend, user_id):
        room, (host, guest) = await room_with(listener, friend)

        await send(host, "participant.kick", user_id=user_id)
        assert (await next_of(host, "error"))["code"] == "not_found"
        await close_all(host, guest)


# --------------------------------------------------------------------------
# The service (used by the consumer; REST and mobile share the rule)
# --------------------------------------------------------------------------
class TestService:
    async def test_kick(self, listener, spammer):
        room = await create_room(host=listener, name="Room")
        await join_room(room_id=room.id, user=spammer)

        await remove_participant(room_id=room.id, host=listener, user_id=spammer.id, ban=False)
        assert not await is_participant(room, spammer)
        assert not await is_banned(room, spammer)

    async def test_ban(self, listener, spammer):
        room = await create_room(host=listener, name="Room")
        await join_room(room_id=room.id, user=spammer)

        await remove_participant(room_id=room.id, host=listener, user_id=spammer.id, ban=True)
        assert await is_banned(room, spammer)
        with pytest.raises(services.Banned):
            await join_room(room_id=room.id, user=spammer)

    async def test_errors(self, listener, friend, spammer):
        room = await create_room(host=listener, name="Room")
        await join_room(room_id=room.id, user=friend)

        with pytest.raises(services.NotHost):
            await remove_participant(room_id=room.id, host=friend, user_id=listener.id, ban=False)
        with pytest.raises(services.NotParticipant):
            await remove_participant(room_id=room.id, host=listener, user_id=spammer.id, ban=True)
        with pytest.raises(services.CannotRemoveSelf):
            await remove_participant(room_id=room.id, host=listener, user_id=listener.id, ban=False)

    async def test_a_closed_room(self, listener, spammer):
        room = await create_room(host=listener, name="Room")
        await join_room(room_id=room.id, user=spammer)
        await leave_room(room_id=room.id, user=spammer)
        await leave_room(room_id=room.id, user=listener)  # closes it

        with pytest.raises(services.RoomClosed):
            await remove_participant(room_id=room.id, host=listener, user_id=spammer.id, ban=True)


# --------------------------------------------------------------------------
# Room audio: a removed user loses the WebRTC stream too (review on #156)
# --------------------------------------------------------------------------
class TestRoomAudio:
    @pytest.mark.parametrize("ban", [False, True])
    async def test_the_media_server_disconnects_them(self, listener, spammer, go, ban):
        room = await create_room(host=listener, name="Room")
        await join_room(room_id=room.id, user=spammer)

        await remove_participant(room_id=room.id, host=listener, user_id=spammer.id, ban=ban)
        await go.wait_for(1)
        assert go.calls == [(room.id, {"action": "remove", "user": str(spammer.id)})]

    async def test_over_the_socket_too(self, listener, spammer, go):
        room, (host, bad) = await room_with(listener, spammer)

        await send(host, "participant.ban", user_id=spammer.id)
        await closed_with(bad)
        await go.wait_for(1)
        assert go.calls == [(room.id, {"action": "remove", "user": str(spammer.id)})]
        await close_all(host)

    async def test_they_are_removed_even_if_the_media_server_is_down(self, listener, spammer, go):
        go.down = True
        room = await create_room(host=listener, name="Room")
        await join_room(room_id=room.id, user=spammer)

        await remove_participant(room_id=room.id, host=listener, user_id=spammer.id, ban=True)
        assert not await is_participant(room, spammer)
        assert await is_banned(room, spammer)
        await go.wait_for(4)  # the first try and three retries, then it gives up
        await asyncio.sleep(0.05)
        assert go.attempts == 4

    async def test_a_failed_removal_is_retried(self, listener, spammer, go):
        go.fail_first = 2
        room = await create_room(host=listener, name="Room")
        await join_room(room_id=room.id, user=spammer)

        await remove_participant(room_id=room.id, host=listener, user_id=spammer.id, ban=False)
        await go.wait_for(3)
        assert go.calls == [(room.id, {"action": "remove", "user": str(spammer.id)})]

    async def test_retrying_does_not_hold_up_the_host(self, listener, spammer, go, settings):
        settings.MEDIA_REMOVE_RETRY_SECONDS = (1,)
        go.down = True
        room = await create_room(host=listener, name="Room")
        await join_room(room_id=room.id, user=spammer)

        started = asyncio.get_running_loop().time()
        await remove_participant(room_id=room.id, host=listener, user_id=spammer.id, ban=False)
        assert asyncio.get_running_loop().time() - started < 0.5

    async def test_nothing_is_sent_without_a_media_server(self, listener, spammer, go, settings):
        settings.MEDIA_SERVER_SECRET = ""
        room = await create_room(host=listener, name="Room")
        await join_room(room_id=room.id, user=spammer)

        await remove_participant(room_id=room.id, host=listener, user_id=spammer.id, ban=False)
        await asyncio.sleep(0.05)
        assert go.attempts == 0

    async def test_they_cannot_get_a_new_media_token(self, listener, spammer):
        room = await create_room(host=listener, name="Room")
        await join_room(room_id=room.id, user=spammer)
        await remove_participant(room_id=room.id, host=listener, user_id=spammer.id, ban=False)

        client = APIClient()
        client.force_authenticate(spammer)
        response = await sync_to_async(client.post)(
            reverse("rooms:room-media-token", args=[room.id])
        )
        assert response.status_code in (403, 404)
