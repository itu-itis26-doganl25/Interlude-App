"""
Room chat (WBS-10.2): real-time messages on the room WebSocket, stored so
history survives reconnects. Written before the code (test-first).

Message kinds (v4): text (people), system (joins, leaves, host changes) and
request (song requests, filled in by WBS-9.6). Whispers come with WBS-10.5.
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


@pytest.fixture
def friend(db):
    return User.objects.create_user("friend1", "friend1@example.com", "pw-123456!")


@pytest.fixture
def stranger(db):
    return User.objects.create_user("stranger1", "stranger1@example.com", "pw-123456!")


# --------------------------------------------------------------------------
# Helpers (same shape as test_presence.py)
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
    """Open the room socket; return it with its snapshot."""
    from config.asgi import application

    socket = WebsocketCommunicator(
        application, f"/ws/rooms/{room_id}/",
        headers=[ORIGIN, (b"cookie", await session_cookie(user))],
    )
    connected, _ = await socket.connect(timeout=TIMEOUT)
    assert connected
    message = await socket.receive_json_from(timeout=TIMEOUT)
    if message["type"] != "room.snapshot":
        return socket, message  # e.g. join_request.pending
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


async def say(socket, text, **extra):
    await socket.send_json_to({"type": "chat.send", "payload": {"text": text, **extra}})


def user_ref(user):
    return {"id": user.id, "username": user.username}


@sync_to_async
def stored():
    return list(ChatMessage.objects.order_by("id").values_list("kind", "text"))


@sync_to_async
def add_messages(room, author, count):
    return [
        ChatMessage.objects.create(room=room, author=author, kind="text", text=f"m{n}").pk
        for n in range(count)
    ]


@sync_to_async
def get_history(user, room_id, **params):
    client = APIClient()
    client.force_authenticate(user)
    return client.get(reverse("rooms:room-messages", args=[room_id]), params)


async def room_with_two(listener, friend):
    """A room with listener (host) and friend, both connected, past the join noise."""
    room = await create_room(host=listener, name="Friday Night")
    await join_room(room_id=room.id, user=friend)
    host, _ = await connect(room.id, listener)
    guest, _ = await connect(room.id, friend)
    await next_of(host, "participant.online")
    return room, host, guest


# --------------------------------------------------------------------------
# Sending and receiving
# --------------------------------------------------------------------------
class TestSending:
    async def test_everyone_gets_the_message_including_the_sender(self, listener, friend):
        room, host, guest = await room_with_two(listener, friend)

        await say(guest, "hello!", client_id="c-1")
        for socket in (host, guest):
            message = (await next_of(socket, "chat.message"))["message"]
            assert message["kind"] == "text"
            assert message["author"] == user_ref(friend)
            assert message["text"] == "hello!"
            assert isinstance(message["id"], int)
            assert message["created_at"]
            assert message["song"] is None
            assert message["request_status"] is None
        await host.disconnect()
        await guest.disconnect()

    async def test_sender_gets_back_their_client_id_others_do_not(self, listener, friend):
        """The app shows a pending bubble and swaps it for the saved message."""
        room, host, guest = await room_with_two(listener, friend)
        await say(guest, "hello!", client_id="c-1")
        assert (await next_of(guest, "chat.message"))["message"]["client_id"] == "c-1"
        assert "client_id" not in (await next_of(host, "chat.message"))["message"]
        await host.disconnect()
        await guest.disconnect()

    async def test_messages_are_stored(self, listener, friend):
        room, host, guest = await room_with_two(listener, friend)
        await say(guest, "  hello!  ")
        await next_of(host, "chat.message")
        assert ("text", "hello!") in await stored()  # trimmed
        await host.disconnect()
        await guest.disconnect()

    @pytest.mark.parametrize("text", ["", "   ", "x" * 501, None, 42])
    async def test_empty_too_long_or_non_text_is_refused(self, listener, friend, text):
        room, host, guest = await room_with_two(listener, friend)
        await guest.send_json_to({"type": "chat.send", "payload": {"text": text}})
        assert (await next_of(guest, "error"))["code"] == "message_invalid"
        await no_chat(host)
        assert ("text", text) not in await stored()
        await host.disconnect()
        await guest.disconnect()

    async def test_500_characters_is_fine(self, listener, friend):
        room, host, guest = await room_with_two(listener, friend)
        await say(guest, "x" * 500)
        assert len((await next_of(host, "chat.message"))["message"]["text"]) == 500
        await host.disconnect()
        await guest.disconnect()

    async def test_flooding_is_slowed_down(self, listener, friend):
        room, host, guest = await room_with_two(listener, friend)
        for n in range(5):
            await say(guest, f"m{n}")
            await next_of(guest, "chat.message")
        await say(guest, "one too many")
        error = await next_of(guest, "error")
        assert error["code"] == "slow_down"
        assert error["action"] == "chat.send"
        texts = [text for kind, text in await stored() if kind == "text"]
        assert texts == ["m0", "m1", "m2", "m3", "m4"]
        await host.disconnect()
        await guest.disconnect()

    async def test_the_limit_is_per_person(self, listener, friend):
        room, host, guest = await room_with_two(listener, friend)
        for n in range(5):
            await say(guest, f"m{n}")
            await next_of(guest, "chat.message")
        await say(host, "my turn")
        assert (await next_of(host, "chat.message"))["message"]["text"] in {
            "m0", "m1", "m2", "m3", "m4", "my turn",
        }
        await host.disconnect()
        await guest.disconnect()

    async def test_rooms_have_separate_chats(self, listener, friend):
        room_a = await create_room(host=listener, name="A")
        room_b = await create_room(host=friend, name="B")
        socket_a, _ = await connect(room_a.id, listener)
        socket_b, _ = await connect(room_b.id, friend)
        await say(socket_b, "only in B")
        await next_of(socket_b, "chat.message")
        await no_chat(socket_a)
        await socket_a.disconnect()
        await socket_b.disconnect()


# --------------------------------------------------------------------------
# System messages: joins, leaves and host changes appear in the chat
# --------------------------------------------------------------------------
class TestSystemMessages:
    async def test_join_leave_and_host_change_are_posted(self, listener, friend):
        room = await create_room(host=listener, name="Friday Night")
        guest_socket_owner = friend
        host, _ = await connect(room.id, listener)

        await join_room(room_id=room.id, user=guest_socket_owner)
        joined = (await next_of(host, "chat.message"))["message"]
        assert joined["kind"] == "system"
        assert joined["author"] is None
        assert joined["text"] == "friend1 joined the room"

        guest, _ = await connect(room.id, friend)
        await leave_room(room_id=room.id, user=listener)
        left = (await next_of(guest, "chat.message"))["message"]
        host_changed = (await next_of(guest, "chat.message"))["message"]
        assert left["text"] == "listener1 left the room"
        assert host_changed["text"] == "friend1 is now the host"
        assert all(m["kind"] == "system" for m in (left, host_changed))
        await guest.disconnect()

    async def test_creating_a_room_posts_nothing(self, listener):
        await create_room(host=listener, name="Friday Night")
        assert await stored() == []

    async def test_rejoining_posts_nothing(self, listener, friend):
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        await join_room(room_id=room.id, user=friend)
        assert await stored() == [("system", "friend1 joined the room")]

    async def test_approved_joiner_is_announced(self, listener, friend):
        room = await create_room(
            host=listener, name="Secret", is_private=True, auto_approve=False
        )
        await join_room(room_id=room.id, user=friend, invite=room.invite_token)
        request_id = (await sync_to_async(list)(room.join_requests.all()))[0].pk
        await sync_to_async(services.decide_join_request)(
            room_id=room.id, request_id=request_id, host=listener, approve=True
        )
        assert await stored() == [("system", "friend1 joined the room")]


# --------------------------------------------------------------------------
# History: the snapshot carries recent messages; older ones over REST
# --------------------------------------------------------------------------
class TestHistory:
    async def test_snapshot_has_the_last_50_messages_oldest_first(self, listener):
        room = await create_room(host=listener, name="Friday Night")
        ids = await add_messages(room, listener, 60)
        socket, snapshot = await connect(room.id, listener)
        assert [m["id"] for m in snapshot["recent_messages"]] == ids[-50:]
        await socket.disconnect()

    async def test_reconnecting_brings_back_what_you_missed(self, listener, friend):
        room, host, guest = await room_with_two(listener, friend)
        await guest.disconnect()
        await say(host, "while you were away")
        await next_of(host, "chat.message")

        guest, snapshot = await connect(room.id, friend)
        assert snapshot["recent_messages"][-1]["text"] == "while you were away"
        await guest.disconnect()
        await host.disconnect()

    async def test_older_messages_page_by_page(self, listener):
        room = await create_room(host=listener, name="Friday Night")
        ids = await add_messages(room, listener, 120)

        first = await get_history(listener, room.id)
        assert first.status_code == 200
        body = first.json()
        assert [m["id"] for m in body["results"]] == ids[::-1][:50]  # newest first
        assert body["next_before"] == ids[70]

        second = (await get_history(listener, room.id, before=body["next_before"])).json()
        assert [m["id"] for m in second["results"]] == ids[::-1][50:100]

        last = (await get_history(listener, room.id, before=second["next_before"])).json()
        assert [m["id"] for m in last["results"]] == ids[::-1][100:]
        assert last["next_before"] is None

    async def test_history_is_for_participants_only(self, listener, stranger):
        room = await create_room(host=listener, name="Friday Night")
        response = await get_history(stranger, room.id)
        assert response.status_code == 404

    async def test_history_of_a_closed_room_is_gone_for_everyone(self, listener):
        room = await create_room(host=listener, name="Friday Night")
        await leave_room(room_id=room.id, user=listener)
        assert (await get_history(listener, room.id)).status_code == 404

    @pytest.mark.parametrize("before", ["abc", "-1"])
    async def test_bad_cursor_is_a_400(self, listener, before):
        room = await create_room(host=listener, name="Friday Night")
        response = await get_history(listener, room.id, before=before)
        assert response.status_code == 400


# --------------------------------------------------------------------------
# Who sees the chat
# --------------------------------------------------------------------------
class TestPrivacy:
    async def test_waiting_joiners_see_no_chat(self, listener, friend):
        room = await create_room(
            host=listener, name="Secret", is_private=True, auto_approve=False
        )
        await join_room(room_id=room.id, user=friend, invite=room.invite_token)
        host, _ = await connect(room.id, listener)
        waiting, first = await connect(room.id, friend)
        assert first["type"] == "join_request.pending"

        await say(host, "secret plans")
        await next_of(host, "chat.message")
        await no_chat(waiting)
        await waiting.disconnect()
        await host.disconnect()

    async def test_waiting_joiners_cannot_post(self, listener, friend):
        room = await create_room(
            host=listener, name="Secret", is_private=True, auto_approve=False
        )
        await join_room(room_id=room.id, user=friend, invite=room.invite_token)
        waiting, _ = await connect(room.id, friend)
        await say(waiting, "let me in")
        assert (await next_of(waiting, "error"))["code"] == "not_a_participant"
        assert await stored() == []
        await waiting.disconnect()

    async def test_deleting_an_account_deletes_their_messages(self, listener, friend):
        """WBS-4.5: chat messages go with the account; system messages stay."""
        # No sockets here: a closing socket would post "left the room" later.
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        await add_messages(room, friend, 2)

        await sync_to_async(friend.delete)()
        assert await stored() == [("system", "friend1 joined the room")]


# --------------------------------------------------------------------------
# Replies: a message can answer an earlier one, shown quoted above it
# --------------------------------------------------------------------------
post_message = sync_to_async(services.post_message)
post_whisper = sync_to_async(services.post_whisper)


class TestReplies:
    async def test_a_reply_carries_the_message_it_answers(self, listener, friend):
        room, host, guest = await room_with_two(listener, friend)
        original = await post_message(room_id=room.id, user=listener, text="first song?")
        for socket in (host, guest):
            await next_of(socket, "chat.message")

        await say(guest, "this one!", reply_to=original.id)
        message = (await next_of(host, "chat.message"))["message"]
        assert message["text"] == "this one!"
        assert message["reply_to"] == {
            "id": original.id, "kind": "text", "author": user_ref(listener),
            "text": "first song?", "song": None,
        }
        for socket in (host, guest):
            await socket.disconnect()

    async def test_history_and_snapshot_include_the_reply(self, listener, friend):
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        original = await post_message(room_id=room.id, user=listener, text="hi")
        await post_message(room_id=room.id, user=friend, text="hey", reply_to=original.id)

        response = await get_history(friend, room.id)
        assert response.status_code == 200
        newest = response.json()["results"][0]
        assert newest["reply_to"]["id"] == original.id
        socket, snapshot = await connect(room.id, friend)
        assert snapshot["recent_messages"][-1]["reply_to"]["text"] == "hi"
        await socket.disconnect()

    async def test_plain_messages_have_no_reply(self, listener, friend):
        room, host, guest = await room_with_two(listener, friend)
        await say(guest, "hello")
        assert (await next_of(host, "chat.message"))["message"]["reply_to"] is None
        for socket in (host, guest):
            await socket.disconnect()

    async def test_a_bad_or_unknown_reply_is_refused(self, listener, friend):
        room, host, guest = await room_with_two(listener, friend)
        for bad in ("abc", 999999, True):
            await say(guest, "hm", reply_to=bad)
            error = await next_of(guest, "error")
            assert error["code"] == "message_invalid"
        await no_chat(host)
        assert ("text", "hm") not in await stored()
        for socket in (host, guest):
            await socket.disconnect()

    async def test_cannot_reply_to_a_message_from_another_room(self, listener, friend):
        mine = await create_room(host=listener, name="Mine")
        await join_room(room_id=mine.id, user=friend)
        other = await create_room(host=friend, name="Other")
        elsewhere = await post_message(room_id=other.id, user=friend, text="over here")
        with pytest.raises(services.CannotReply):
            await post_message(room_id=mine.id, user=friend, text="x", reply_to=elsewhere.id)

    async def test_cannot_reply_to_a_system_message(self, listener, friend):
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        system = await sync_to_async(
            lambda: ChatMessage.objects.filter(room=room, kind="system").first()
        )()
        with pytest.raises(services.CannotReply):
            await post_message(room_id=room.id, user=friend, text="x", reply_to=system.id)

    async def test_a_whisper_is_never_quoted_in_public(self, listener, friend, stranger):
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        await join_room(room_id=room.id, user=stranger)
        secret = await post_whisper(room_id=room.id, user=listener, to=friend.id, text="psst")

        # Not to the whole room, not to a third person, and not by someone who never saw it.
        with pytest.raises(services.CannotReply):
            await post_message(room_id=room.id, user=friend, text="x", reply_to=secret.id)
        with pytest.raises(services.CannotReply):
            await post_whisper(
                room_id=room.id, user=friend, to=stranger.id, text="x", reply_to=secret.id
            )
        with pytest.raises(services.CannotReply):
            await post_whisper(
                room_id=room.id, user=stranger, to=friend.id, text="x", reply_to=secret.id
            )

        reply = await post_whisper(
            room_id=room.id, user=friend, to=listener.id, text="what?", reply_to=secret.id
        )
        assert reply.reply_to_id == secret.id

    async def test_a_whisper_can_answer_a_public_message(self, listener, friend):
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        public = await post_message(room_id=room.id, user=listener, text="who picked this?")
        reply = await post_whisper(
            room_id=room.id, user=friend, to=listener.id, text="me", reply_to=public.id
        )
        assert reply.reply_to_id == public.id

    async def test_the_reply_stays_when_the_original_is_deleted(self, listener, friend):
        room = await create_room(host=listener, name="Friday Night")
        await join_room(room_id=room.id, user=friend)
        original = await post_message(room_id=room.id, user=listener, text="hi")
        reply = await post_message(room_id=room.id, user=friend, text="hey", reply_to=original.id)
        await sync_to_async(original.delete)()
        reply = await sync_to_async(ChatMessage.objects.get)(pk=reply.pk)
        assert reply.reply_to_id is None and reply.text == "hey"
