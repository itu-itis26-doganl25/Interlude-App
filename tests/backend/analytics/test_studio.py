"""WBS-12.2: Studio figures for the musician's own tracks, with the previous period."""

from datetime import datetime, time, timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.accounts.models import User
from apps.analytics.models import ListeningEvent
from apps.catalogue.models import SongLike
from apps.profiles.models import Follow
from apps.rooms.models import Room

pytestmark = pytest.mark.django_db

STUDIO = reverse("analytics:studio")
PLAY = ListeningEvent.EventType.PLAY
SKIP = ListeningEvent.EventType.SKIP
COMPLETE = ListeningEvent.EventType.COMPLETE
METRICS = (
    "plays",
    "unique_listeners",
    "listening_seconds",
    "completion_rate",
    "skip_rate",
    "room_plays",
    "solo_plays",
)


def days_ago(n: int):
    return timezone.localdate() - timedelta(days=n)


def values(data: dict) -> dict:
    return {name: data[name]["value"] for name in METRICS}


def previous(data: dict) -> dict:
    return {name: data[name]["previous"] for name in METRICS}


@pytest.fixture
def second_listener(db):
    return User.objects.create_user(
        username="listener2", email="listener2@example.com", password="pw-123456!"
    )


@pytest.fixture
def dataset(musician, other_musician, listener, second_listener, make_song, make_event):
    """
    Last 7 days: 4 listens started, 1 completed (200 s), 1 skipped at 40 s in a
    room (counted), 1 skipped at 10 s (not counted), 1 still open.
    The 7 days before: 1 listen started and completed.
    """
    alpha = make_song(musician, "Alpha", duration=200)
    beta = make_song(musician, "Beta", duration=180)
    room = Room.objects.create(name="Room", host=listener)
    day = days_ago(1)

    make_event(alpha, listener, PLAY, on=day)
    make_event(alpha, listener, COMPLETE, on=day, position=200)
    make_event(alpha, second_listener, PLAY, on=day, room=room)
    make_event(alpha, second_listener, SKIP, on=day, room=room, position=40)
    make_event(beta, second_listener, PLAY, on=day)
    make_event(beta, second_listener, SKIP, on=day, position=10)
    make_event(alpha, listener, PLAY, on=day)

    make_event(alpha, listener, PLAY, on=days_ago(8))
    make_event(alpha, listener, COMPLETE, on=days_ago(8), position=200)

    make_event(alpha, listener, COMPLETE, on=days_ago(20), position=200)  # outside both
    foreign = make_song(other_musician, "Foreign", duration=100)
    make_event(foreign, listener, PLAY, on=day)
    make_event(foreign, listener, COMPLETE, on=day, position=100)


def test_studio_figures_match_the_known_dataset(api_client, musician, dataset):
    api_client.force_authenticate(musician)

    response = api_client.get(STUDIO, {"range": "7d"})

    assert response.status_code == 200
    data = response.json()
    assert values(data) == {
        "plays": 2,
        "unique_listeners": 2,
        "listening_seconds": 250,  # 200 (complete) + 40 + 10 (skips)
        "completion_rate": 25.0,  # 1 completion / 4 starts
        "skip_rate": 50.0,  # 2 skips / 4 starts
        "room_plays": 1,
        "solo_plays": 1,
    }
    assert previous(data) == {
        "plays": 1,
        "unique_listeners": 1,
        "listening_seconds": 200,
        "completion_rate": 100.0,
        "skip_rate": 0.0,
        "room_plays": 0,
        "solo_plays": 1,
    }


def test_range_dates_are_rolling_and_back_to_back(api_client, musician):
    api_client.force_authenticate(musician)

    data = api_client.get(STUDIO, {"range": "7d"}).json()

    today = timezone.localdate()
    assert data["range"] == {
        "name": "7d",
        "start": str(today - timedelta(days=6)),
        "end": str(today),
        "previous_start": str(today - timedelta(days=13)),
        "previous_end": str(today - timedelta(days=7)),
        "tz": timezone.get_current_timezone_name(),
    }


def test_default_range_is_30_days(api_client, musician, dataset):
    api_client.force_authenticate(musician)

    data = api_client.get(STUDIO).json()

    assert data["range"]["name"] == "30d"
    assert data["plays"] == {"value": 4, "previous": 0}  # days 1, 8 and 20 are inside


def test_rates_are_null_without_started_listens(api_client, musician, make_song):
    make_song(musician, "Silent")
    api_client.force_authenticate(musician)

    data = api_client.get(STUDIO, {"range": "90d"}).json()

    assert data["completion_rate"] == {"value": None, "previous": None}
    assert data["skip_rate"] == {"value": None, "previous": None}
    assert data["plays"] == {"value": 0, "previous": 0}
    assert data["listening_seconds"] == {"value": 0, "previous": 0}


def test_complete_without_known_length_uses_the_reached_position(
    api_client, musician, listener, make_song, make_event
):
    song = make_song(musician, "No length", duration=None)
    make_event(song, listener, COMPLETE, on=days_ago(1), position=95)
    api_client.force_authenticate(musician)

    data = api_client.get(STUDIO, {"range": "7d"}).json()

    assert data["listening_seconds"]["value"] == 95


def test_rates_never_exceed_100(api_client, musician, listener, make_song, make_event):
    song = make_song(musician, "Edge", duration=60)
    make_event(song, listener, PLAY, on=days_ago(8))  # started in the previous period
    make_event(song, listener, COMPLETE, on=days_ago(1), position=60)
    make_event(song, listener, PLAY, on=days_ago(1))
    make_event(song, listener, COMPLETE, on=days_ago(1), position=60)
    api_client.force_authenticate(musician)

    data = api_client.get(STUDIO, {"range": "7d"}).json()

    assert data["completion_rate"]["value"] == 100.0


def test_deleted_listeners_count_as_plays_not_listeners(
    api_client, musician, make_song, make_event
):
    song = make_song(musician, "Anon", duration=60)
    make_event(song, None, COMPLETE, on=days_ago(1), position=60)
    api_client.force_authenticate(musician)

    data = api_client.get(STUDIO, {"range": "7d"}).json()

    assert data["plays"]["value"] == 1
    assert data["unique_listeners"]["value"] == 0


def test_unknown_range_is_rejected(api_client, musician):
    api_client.force_authenticate(musician)

    response = api_client.get(STUDIO, {"range": "1y"})

    assert response.status_code == 400
    assert response.data["error"]["code"] == "validation_error"
    assert response.data["error"]["message"].startswith("range:")


def test_anonymous_gets_401(api_client):
    response = api_client.get(STUDIO)

    assert response.status_code == 401
    assert response.data["error"]["code"] == "not_authenticated"


def test_listeners_get_403(api_client, listener):
    api_client.force_authenticate(listener)

    response = api_client.get(STUDIO)

    assert response.status_code == 403
    assert response.data["error"]["code"] == "permission_denied"


def test_only_own_tracks_count(api_client, other_musician, dataset):
    api_client.force_authenticate(other_musician)

    data = api_client.get(STUDIO, {"range": "7d"}).json()

    assert data["plays"]["value"] == 1  # only "Foreign"
    assert data["unique_listeners"]["value"] == 1


def test_response_reveals_no_listener(api_client, musician, listener, dataset):
    api_client.force_authenticate(musician)

    body = str(api_client.get(STUDIO, {"range": "7d"}).json())

    assert listener.username not in body
    assert "listener2" not in body
    assert "user" not in body


def like_on(song, user, day) -> None:
    created = SongLike.objects.create(song=song, user=user)
    when = datetime.combine(day, time(12), tzinfo=timezone.get_current_timezone())
    SongLike.objects.filter(pk=created.pk).update(created_at=when)


def test_likes_given_in_each_period(
    api_client, musician, other_musician, listener, second_listener, make_song
):
    song = make_song(musician, "Liked")
    foreign = make_song(other_musician, "Foreign")
    like_on(song, listener, days_ago(1))
    like_on(song, second_listener, days_ago(2))
    like_on(song, other_musician, days_ago(9))  # previous 7 days
    like_on(foreign, listener, days_ago(1))  # another musician's track
    SongLike.objects.create(song=foreign, user=second_listener)
    api_client.force_authenticate(musician)

    data = api_client.get(STUDIO, {"range": "7d"}).json()

    assert data["likes"] == {"value": 2, "previous": 1}
    assert listener.username not in str(data)


def follow_on(follower, followee, day) -> Follow:
    created = Follow.objects.create(follower=follower, followee=followee)
    when = datetime.combine(day, time(12), tzinfo=timezone.get_current_timezone())
    Follow.objects.filter(pk=created.pk).update(created_at=when)
    return created


def test_new_followers_in_each_period(
    api_client, musician, other_musician, listener, second_listener
):
    follow_on(listener, musician, days_ago(0))
    follow_on(second_listener, musician, days_ago(6))  # first day of the range
    follow_on(other_musician, musician, days_ago(7))  # last day of the previous range
    follow_on(listener, other_musician, days_ago(1))  # someone else's follower
    follow_on(musician, listener, days_ago(1))  # following is not being followed
    api_client.force_authenticate(musician)

    data = api_client.get(STUDIO, {"range": "7d"}).json()

    assert data["new_followers"] == {"value": 2, "previous": 1}
    assert listener.username not in str(data)


def test_new_followers_skip_unfollows_and_inactive_accounts(
    api_client, musician, listener, second_listener
):
    follow_on(listener, musician, days_ago(1)).delete()
    follow_on(second_listener, musician, days_ago(1))
    second_listener.is_active = False
    second_listener.save(update_fields=["is_active"])
    api_client.force_authenticate(musician)

    data = api_client.get(STUDIO, {"range": "7d"}).json()

    assert data["new_followers"] == {"value": 0, "previous": 0}


def test_query_count_does_not_grow_with_the_data(
    api_client, musician, listener, dataset, make_song, django_assert_max_num_queries
):
    for i in range(5):
        like_on(make_song(musician, f"S{i}"), listener, days_ago(1))
    api_client.force_authenticate(musician)

    with django_assert_max_num_queries(6):  # events, likes and follows, per period
        assert api_client.get(STUDIO, {"range": "7d"}).status_code == 200
