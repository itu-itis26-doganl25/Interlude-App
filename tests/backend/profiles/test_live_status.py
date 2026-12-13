"""
Live listening status for friends (WBS-10.3). Written before the code (test-first).

Friends (mutual follows) see what someone is listening to right now: alone, or
in a room. It appears as `now_playing` on GET /api/me/friends/ and on a friend's
profile. The status is worked out from what the server already knows:

- in a room: an open room socket (RoomConnection) in an open room whose song is
  playing (WBS-11.2);
- alone: their latest listening event is a play that started less than the
  song's length ago, with no skip or complete after it.

A private room is never named. Anyone can hide their status with the
"Show Listening now" setting (GET/PATCH /api/me/privacy/).
"""
from datetime import timedelta
from itertools import count

import pytest
from django.db import connection
from django.test.utils import CaptureQueriesContext
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import User
from apps.analytics.models import ListeningEvent
from apps.rooms import services as rooms
from apps.rooms.models import RoomConnection

pytestmark = pytest.mark.django_db

FRIENDS = "/api/me/friends/"
PRIVACY = "/api/me/privacy/"
SONG_KEYS = {"id", "title", "artist", "album", "cover", "duration_seconds"}
_channels = count()


# --------------------------------------------------------------------------
# Helpers
# --------------------------------------------------------------------------
@pytest.fixture
def me(listener, api_client):
    api_client.force_authenticate(listener)
    return listener


@pytest.fixture
def friend(me, other_listener, follow):
    follow(me, other_listener)
    follow(other_listener, me)
    return other_listener


@pytest.fixture
def song(musician, make_song):
    return _with_length(make_song(musician, title="Night Shift"), 200)


def _with_length(song, seconds):
    song.duration_seconds = seconds
    song.save(update_fields=["duration_seconds"])
    return song


def listen(user, song, *, ago=0, event=ListeningEvent.EventType.PLAY):
    """Record a listening event `ago` seconds in the past."""
    row = ListeningEvent.objects.create(user=user, song=song, event_type=event)
    ListeningEvent.objects.filter(pk=row.pk).update(
        created_at=timezone.now() - timedelta(seconds=ago)
    )
    return row


def in_room(user, song=None, *, private=False, playing=True, online=True):
    """`user` hosts a room playing `song`, with an open socket unless `online` is False."""
    room = rooms.create_room(host=user, name="Indie Friday", is_private=private)
    room.current_song, room.is_playing = song, playing and song is not None
    room.save(update_fields=["current_song", "is_playing"])
    if online:
        RoomConnection.objects.create(room=room, user=user, channel_name=f"test.{next(_channels)}")
    return room


def friend_status(api_client, friend):
    response = api_client.get(FRIENDS)
    assert response.status_code == 200
    [card] = [c for c in response.data["results"] if c["id"] == friend.id]
    return card["now_playing"]


def profile_status(api_client, user):
    response = api_client.get(reverse("profiles:detail", args=[user.pk]))
    assert response.status_code == 200
    return response.data.get("now_playing")


# --------------------------------------------------------------------------
# Listening alone
# --------------------------------------------------------------------------
class TestAlone:
    def test_a_friend_who_just_pressed_play(self, api_client, friend, song):
        listen(friend, song, ago=30)
        status = friend_status(api_client, friend)
        assert status["room"] is None
        assert set(status["song"]) == SONG_KEYS
        assert status["song"]["id"] == song.id
        assert status["song"]["title"] == "Night Shift"

    def test_nothing_played_yet(self, api_client, friend):
        assert friend_status(api_client, friend) is None

    def test_play_longer_ago_than_the_song_is_over(self, api_client, friend, song):
        listen(friend, song, ago=200 + 120)  # 200 s song, past the grace margin
        assert friend_status(api_client, friend) is None

    def test_a_little_past_the_end_still_counts(self, api_client, friend, song):
        """Buffering and pauses make songs end a bit later than their length."""
        listen(friend, song, ago=210)
        assert friend_status(api_client, friend) is not None

    @pytest.mark.parametrize("ended", [ListeningEvent.EventType.SKIP,
                                       ListeningEvent.EventType.COMPLETE])
    def test_skipped_or_finished(self, api_client, friend, song, ended):
        listen(friend, song, ago=60)
        listen(friend, song, ago=5, event=ended)
        assert friend_status(api_client, friend) is None

    def test_the_latest_play_wins(self, api_client, friend, song, musician, make_song):
        other = _with_length(make_song(musician, title="Other"), 200)
        listen(friend, song, ago=100)
        listen(friend, song, ago=90, event=ListeningEvent.EventType.SKIP)
        listen(friend, other, ago=10)
        assert friend_status(api_client, friend)["song"]["id"] == other.id

    def test_song_of_unknown_length(self, api_client, friend, musician, make_song):
        """Without a length, assume a typical song (shows for a while, then not)."""
        unknown = make_song(musician, title="Unknown")
        listen(friend, unknown, ago=60)
        assert friend_status(api_client, friend) is not None
        ListeningEvent.objects.update(created_at=timezone.now() - timedelta(hours=1))
        assert friend_status(api_client, friend) is None

    def test_unpublished_song_is_not_shown(self, api_client, friend, song):
        listen(friend, song, ago=30)
        song.is_published = False
        song.save(update_fields=["is_published"])
        assert friend_status(api_client, friend) is None


# --------------------------------------------------------------------------
# In a room
# --------------------------------------------------------------------------
class TestInARoom:
    def test_public_room_is_named(self, api_client, friend, song):
        room = in_room(friend, song)
        status = friend_status(api_client, friend)
        assert status["song"]["id"] == song.id
        assert status["room"] == {"visibility": "public", "id": room.id, "name": "Indie Friday"}

    def test_private_room_is_not_named(self, api_client, friend, song):
        in_room(friend, song, private=True)
        assert friend_status(api_client, friend)["room"] == {"visibility": "private"}

    def test_paused_room(self, api_client, friend, song):
        in_room(friend, song, playing=False)
        assert friend_status(api_client, friend) is None

    def test_room_with_nothing_loaded(self, api_client, friend):
        in_room(friend)
        assert friend_status(api_client, friend) is None

    def test_not_connected_to_the_room(self, api_client, friend, song):
        """Still a participant (e.g. in the reconnect grace period), but no open socket."""
        in_room(friend, song, online=False)
        assert friend_status(api_client, friend) is None

    def test_closed_room(self, api_client, friend, song):
        room = in_room(friend, song)
        room.is_active = False
        room.save(update_fields=["is_active"])
        assert friend_status(api_client, friend) is None

    def test_guest_in_someone_elses_room(self, api_client, friend, song, third_listener):
        room = in_room(third_listener, song)
        rooms.join_room(room_id=room.id, user=friend)
        RoomConnection.objects.create(room=room, user=friend, channel_name="test.guest")
        assert friend_status(api_client, friend)["room"]["id"] == room.id

    def test_room_wins_over_listening_alone(self, api_client, friend, song, musician, make_song):
        alone = _with_length(make_song(musician, title="Alone"), 200)
        listen(friend, alone, ago=10)
        room = in_room(friend, song)
        status = friend_status(api_client, friend)
        assert status["song"]["id"] == song.id
        assert status["room"]["id"] == room.id


# --------------------------------------------------------------------------
# Who may see it
# --------------------------------------------------------------------------
class TestWhoSees:
    def test_on_a_friends_profile(self, api_client, friend, song):
        room = in_room(friend, song)
        assert profile_status(api_client, friend)["room"]["id"] == room.id

    def test_friend_listening_to_nothing_on_their_profile(self, api_client, friend):
        assert profile_status(api_client, friend) is None

    def test_not_shown_to_someone_they_do_not_follow_back(
        self, api_client, me, other_listener, follow, song
    ):
        follow(me, other_listener)  # one-way
        listen(other_listener, song, ago=10)
        assert profile_status(api_client, other_listener) is None

    def test_not_shown_to_strangers(self, api_client, me, other_listener, song):
        in_room(other_listener, song)
        assert profile_status(api_client, other_listener) is None

    def test_own_profile_has_no_status(self, api_client, me, song):
        listen(me, song, ago=10)
        assert profile_status(api_client, me) is None

    def test_hidden_by_the_friend(self, api_client, friend, song):
        listen(friend, song, ago=10)
        friend.show_listening_now = False
        friend.save(update_fields=["show_listening_now"])
        assert friend_status(api_client, friend) is None
        assert profile_status(api_client, friend) is None

    def test_friends_list_uses_a_fixed_number_of_queries(
        self, api_client, me, follow, musician, make_song
    ):
        song = _with_length(make_song(musician), 200)

        def add_friend(i, *, room):
            user = User.objects.create_user(username=f"pal{i:02}", email=f"pal{i}@example.com")
            follow(me, user)
            follow(user, me)
            if room:
                in_room(user, song, private=i % 2 == 0)
            else:
                listen(user, song, ago=10)

        add_friend(0, room=True)
        add_friend(1, room=False)
        with CaptureQueriesContext(connection) as few:
            api_client.get(FRIENDS)
        for i in range(2, 12):
            add_friend(i, room=i % 3 == 0)
        with CaptureQueriesContext(connection) as many:
            response = api_client.get(FRIENDS)
        assert all(card["now_playing"] for card in response.data["results"])
        assert len(many) == len(few)


# --------------------------------------------------------------------------
# The "Show Listening now" setting
# --------------------------------------------------------------------------
class TestPrivacySetting:
    def test_on_by_default(self, api_client, me):
        response = api_client.get(PRIVACY)
        assert response.status_code == 200
        assert response.data == {"show_listening_now": True}

    def test_turn_it_off_and_on(self, api_client, me):
        response = api_client.patch(PRIVACY, {"show_listening_now": False}, format="json")
        assert response.status_code == 200
        assert response.data == {"show_listening_now": False}
        me.refresh_from_db()
        assert me.show_listening_now is False
        api_client.patch(PRIVACY, {"show_listening_now": True}, format="json")
        me.refresh_from_db()
        assert me.show_listening_now is True

    def test_must_be_true_or_false(self, api_client, me):
        response = api_client.patch(PRIVACY, {"show_listening_now": "maybe"}, format="json")
        assert response.status_code == 400

    def test_needs_login(self, api_client):
        assert api_client.get(PRIVACY).status_code in (401, 403)
        assert api_client.patch(PRIVACY, {}, format="json").status_code in (401, 403)
