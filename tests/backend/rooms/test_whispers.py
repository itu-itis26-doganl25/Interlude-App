"""
Whispers (WBS-10.5, FR-61, NFR-14): a private chat message from one participant
to another, seen only by the two of them. Written before the code (test-first).

Protocol: the sender sends chat.whisper {to: user id, text, client_id}. The
message is stored with kind "whisper" and a recipient, and only the sender's
and the recipient's sockets get it as chat.message.
"""
import pytest
from asgiref.sync import sync_to_async
from channels.testing import WebsocketCommunicator
from django.test import Client
from django.urls import reverse
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.rooms import services
from apps.rooms.models import ChatMessage

pytestmark = [pytest.mark.asyncio, pytest.mark.django_db(transaction=True)]

ORIGIN = (b"origin", b"http://testserver")
TIMEOUT = 2


@pytest.fixture(autouse=True)
def realtime_settings(settings):
    settings.ALLOWED_HOSTS = ["testserver"]
    settings.CHANNEL_LAYERS = {"default": {"BACKEND": "channels.layers.InMemoryChannelLayer"}}
    settings.ROOM_RECONNECT_GRACE_SECONDS = 0.3
    settings.ROOM_CHAT_MAX_MESSAGES = 5
    settings.ROOM_CHAT_WINDOW_SECONDS = 5


def _user(name):
    return User.objects.create_user(name, f"{name}@example.com", "pw-123456!")


@pytest.fixture
def friend(db):
    return _user("friend1")


@pytest.fixture
def third(db):
    return _user("third1")


@pytest.fixture
def stranger(db):
    return _user("stranger1")


# --------------------------------------------------------------------------
# Helpers (same shape as test_chat.py)
# --------------------------------------------------------------------------
create_room = sync_to_async(services.create_room)
join_room = sync_to_async(services.join_room)
leave_room = sync_to_async(services.leave_room)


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
    message = await socket.receive_json_from(timeout=TIMEOUT)
    assert message["type"] == "room.snapshot"
    return socket, message["payload"]


async def next_of(socket, type_):
    while True:
        message = await socket.receive_json_from(timeout=TIMEOUT)
        if message["type"] == type_:
            return message["payload"]


async def no_chat(socket):
    """Assert that no chat message arrives (other messages are ignored)."""
    while True:
        if await socket.receive_nothing(timeout=0.2):
            return
        message = await socket.receive_json_from(timeout=TIMEOUT)
        assert message["type"] != "chat.message", message


async def drain(socket):
    while not await socket.receive_nothing(timeout=0.2):
        await socket.receive_json_from(timeout=TIMEOUT)


async def whisper(socket, to, text, **extra):
    payload = {"to": to, "text": text, **extra}
    await socket.send_json_to({"type": "chat.whisper", "payload": payload})


def user_ref(user):
    return {"id": user.id, "username": user.username}


@sync_to_async
def stored_whispers():
    return list(
        ChatMessage.objects.filter(kind="whisper")
        .order_by("id")
        .values_list("author_id", "recipient_id", "text")
    )


@sync_to_async
def get_history(user, room_id):
    client = APIClient()
    client.force_authenticate(user)
    return client.get(reverse("rooms:room-messages", args=[room_id]))


async def room_with_three(listener, friend, third):
    """listener (host), friend and third in one room, all connected and quiet."""
    room = await create_room(host=listener, name="Friday Night")
    await join_room(room_id=room.id, user=friend)
    await join_room(room_id=room.id, user=third)
    host, _ = await connect(room.id, listener)
    guest, _ = await connect(room.id, friend)
    other, _ = await connect(room.id, third)
    for socket in (host, guest, other):
        await drain(socket)
    return room, host, guest, other


async def close_all(*sockets):
    for socket in sockets:
        await socket.disconnect()


# --------------------------------------------------------------------------
# Sending and receiving
# --------------------------------------------------------------------------
class TestWhisper:
    async def test_only_the_two_parties_get_it(self, listener, friend, third):
        room, host, guest, other = await room_with_three(listener, friend, third)

        await whisper(host, friend.id, "psst, next song is yours")
        for socket in (host, guest):
            message = (await next_of(socket, "chat.message"))["message"]
            assert message["kind"] == "whisper"
            assert message["author"] == user_ref(listener)
            assert message["recipient"] == user_ref(friend)
            assert message["text"] == "psst, next song is yours"
        await no_chat(other)  # FR-61: a third client never receives it
        await close_all(host, guest, other)

    async def test_it_is_stored_with_its_recipient(self, listener, friend, third):
        room, host, guest, other = await room_with_three(listener, friend, third)

        await whisper(guest, listener.id, "  thanks!  ")
        await next_of(guest, "chat.message")
        assert await stored_whispers() == [(friend.id, listener.id, "thanks!")]
        await close_all(host, guest, other)

    async def test_the_sender_gets_its_client_id_back(self, listener, friend, third):
        room, host, guest, other = await room_with_three(listener, friend, third)

        await whisper(guest, listener.id, "hi", client_id="w-1")
        mine = (await next_of(guest, "chat.message"))["message"]
        theirs = (await next_of(host, "chat.message"))["message"]
        assert mine["client_id"] == "w-1"
        assert "client_id" not in theirs
        await close_all(host, guest, other)

    async def test_every_socket_of_both_parties_gets_it(self, listener, friend, third):
        room, host, guest, other = await room_with_three(listener, friend, third)
        phone, _ = await connect(room.id, friend)
        await drain(phone)

        await whisper(host, friend.id, "on your phone too")
        for socket in (guest, phone):
            assert (await next_of(socket, "chat.message"))["message"]["kind"] == "whisper"
        await close_all(host, guest, other, phone)

    async def test_normal_messages_have_no_recipient(self, listener, friend, third):
        room, host, guest, other = await room_with_three(listener, friend, third)

        await host.send_json_to({"type": "chat.send", "payload": {"text": "hello all"}})
        message = (await next_of(other, "chat.message"))["message"]
        assert message["recipient"] is None
        await close_all(host, guest, other)


class TestWhisperRefused:
    async def error_for(self, socket, to, text="hi"):
        await whisper(socket, to, text)
        return (await next_of(socket, "error"))["code"]

    async def test_to_someone_not_in_the_room(self, listener, friend, third, stranger):
        room, host, guest, other = await room_with_three(listener, friend, third)

        assert await self.error_for(guest, stranger.id) == "not_found"
        assert await self.error_for(guest, 999999) == "not_found"
        assert await stored_whispers() == []
        await close_all(host, guest, other)

    async def test_to_someone_who_left(self, listener, friend, third):
        room, host, guest, other = await room_with_three(listener, friend, third)
        await leave_room(room_id=room.id, user=third)

        assert await self.error_for(guest, third.id) == "not_found"
        await close_all(host, guest, other)

    async def test_to_yourself(self, listener, friend, third):
        room, host, guest, other = await room_with_three(listener, friend, third)

        assert await self.error_for(guest, friend.id) == "message_invalid"
        await close_all(host, guest, other)

    @pytest.mark.parametrize("to", [None, "2", True, 1.5])
    async def test_a_bad_recipient(self, listener, friend, third, to):
        room, host, guest, other = await room_with_three(listener, friend, third)

        assert await self.error_for(guest, to) == "not_found"
        await close_all(host, guest, other)

    @pytest.mark.parametrize("text", ["", "   ", "x" * 501, 42, None])
    async def test_bad_text(self, listener, friend, third, text):
        room, host, guest, other = await room_with_three(listener, friend, third)

        assert await self.error_for(guest, listener.id, text) == "message_invalid"
        assert await stored_whispers() == []
        await close_all(host, guest, other)

    async def test_whispers_count_towards_the_flood_limit(self, listener, friend, third):
        room, host, guest, other = await room_with_three(listener, friend, third)

        for n in range(5):
            await whisper(guest, listener.id, f"w{n}")
            await next_of(guest, "chat.message")
        assert await self.error_for(guest, listener.id) == "slow_down"
        await close_all(host, guest, other)


# --------------------------------------------------------------------------
# History: only the two parties ever see a whisper (NFR-14)
# --------------------------------------------------------------------------
class TestWhisperHistory:
    async def test_the_snapshot_shows_it_only_to_the_two(self, listener, friend, third):
        room, host, guest, other = await room_with_three(listener, friend, third)
        await whisper(host, friend.id, "secret")
        await next_of(guest, "chat.message")
        await close_all(host, guest, other)

        for user, sees in ((listener, True), (friend, True), (third, False)):
            socket, snapshot = await connect(room.id, user)
            texts = [m["text"] for m in snapshot["recent_messages"]]
            assert ("secret" in texts) is sees, user.username
            await socket.disconnect()

    async def test_the_history_endpoint_shows_it_only_to_the_two(self, listener, friend, third):
        room, host, guest, other = await room_with_three(listener, friend, third)
        await whisper(host, friend.id, "secret")
        await next_of(guest, "chat.message")
        await close_all(host, guest, other)

        for user, sees in ((listener, True), (friend, True), (third, False)):
            response = await get_history(user, room.id)
            assert response.status_code == 200
            texts = [m["text"] for m in response.json()["results"]]
            assert ("secret" in texts) is sees, user.username
