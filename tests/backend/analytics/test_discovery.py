"""WBS-7.3 / FR-55, FR-56: recently played, trending this week, listening history."""

from datetime import datetime, time, timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.analytics.models import ListeningEvent
from apps.catalogue.models import SongLike

pytestmark = pytest.mark.django_db

RECENT = reverse("analytics:recently-played")
TRENDING = reverse("analytics:trending")
HISTORY = reverse("analytics:history")
PLAY = ListeningEvent.EventType.PLAY
SKIP = ListeningEvent.EventType.SKIP
COMPLETE = ListeningEvent.EventType.COMPLETE


def days_ago(n: int):
    return timezone.localdate() - timedelta(days=n)


def at(event, when: datetime) -> None:
    ListeningEvent.objects.filter(pk=event.pk).update(created_at=when)


def local(day, hour: int) -> datetime:
    return datetime.combine(day, time(hour), tzinfo=timezone.get_current_timezone())


def titles(response) -> list[str]:
    return [song["title"] for song in response.json()]


# --- Recently played (FR-55) ------------------------------------------------------


def test_recently_played_lists_distinct_songs_last_played_first(
    api_client, listener, musician, make_song, make_event
):
    a, b, c = (make_song(musician, t) for t in ("A", "B", "C"))
    for song, hour in ((a, 9), (b, 10), (a, 11), (c, 12)):
        at(make_event(song, listener, PLAY), local(days_ago(1), hour))
    api_client.force_authenticate(listener)

    response = api_client.get(RECENT)

    assert response.status_code == 200
    assert titles(response) == ["C", "A", "B"]  # A appears once, at its latest time


def test_recently_played_is_limited_to_10_songs(
    api_client, listener, musician, make_song, make_event
):
    for i in range(12):
        event = make_event(make_song(musician, f"S{i}"), listener)
        at(event, local(days_ago(1), 0) + timedelta(minutes=i))
    api_client.force_authenticate(listener)

    assert titles(api_client.get(RECENT)) == [f"S{i}" for i in range(11, 1, -1)]


def test_recently_played_only_shows_own_listens(
    api_client, listener, musician, make_song, make_event
):
    make_event(make_song(musician, "Mine"), listener)
    make_event(make_song(musician, "Theirs"), musician)
    api_client.force_authenticate(listener)

    assert titles(api_client.get(RECENT)) == ["Mine"]


def test_recently_played_skips_songs_no_longer_playable(
    api_client, listener, musician, make_song, make_event
):
    gone = make_song(musician, "Gone")
    make_event(gone, listener)
    make_event(make_song(musician, "Here"), listener)
    gone.is_published = False
    gone.save()
    api_client.force_authenticate(listener)

    assert titles(api_client.get(RECENT)) == ["Here"]


def test_recently_played_never_returns_the_audio_file(
    api_client, listener, musician, make_song, make_event
):
    make_event(make_song(musician), listener)
    api_client.force_authenticate(listener)

    song = api_client.get(RECENT).json()[0]

    assert "audio_file" not in song
    assert set(song) == {
        "id", "title", "artist", "album", "album_title", "genres", "cover", "duration_seconds"
    }


def test_recently_played_cover_is_an_absolute_url(
    api_client, listener, musician, make_song, make_event, settings, tmp_path
):
    settings.MEDIA_ROOT = tmp_path
    song = make_song(musician)
    song.cover = "covers/example.png"
    song.save(update_fields=["cover"])
    make_event(song, listener)
    api_client.force_authenticate(listener)

    cover = api_client.get(RECENT).json()[0]["cover"]

    assert cover.startswith("http://testserver/")
    assert cover.endswith("/covers/example.png")


# --- Trending this week (FR-56) ---------------------------------------------------


@pytest.fixture
def week(musician, other_musician, listener, make_song, make_event):
    """Known dataset: Hit 3 plays, Second 2, Third 1 this week; noise must not count."""
    hit, second, third = (make_song(musician, t) for t in ("Hit", "Second", "Third"))
    old = make_song(other_musician, "Old")
    starts_only = make_song(other_musician, "Starts only")
    for _ in range(3):
        make_event(hit, listener, COMPLETE, on=days_ago(1))
    make_event(second, listener, COMPLETE, on=days_ago(6))
    make_event(second, musician, SKIP, on=days_ago(2), position=40)
    make_event(third, listener, COMPLETE, on=days_ago(0))
    make_event(third, listener, SKIP, on=days_ago(0), position=12)  # under 30 s
    for _ in range(5):
        make_event(old, listener, COMPLETE, on=days_ago(8))  # outside the 7 days
        make_event(starts_only, listener, PLAY, on=days_ago(1))  # starts never count
    return {"hit": hit, "second": second, "third": third}


def test_trending_matches_known_dataset(api_client, listener, week):
    api_client.force_authenticate(listener)

    response = api_client.get(TRENDING)

    assert response.status_code == 200
    assert titles(response) == ["Hit", "Second", "Third"]


def test_trending_excludes_unpublished_songs(api_client, listener, week):
    week["hit"].is_published = False
    week["hit"].save()
    api_client.force_authenticate(listener)

    assert titles(api_client.get(TRENDING)) == ["Second", "Third"]


def test_trending_is_limited_to_top_10(api_client, listener, musician, make_song, make_event):
    for i in range(12):
        song = make_song(musician, f"T{i:02}")
        for _ in range(i + 1):
            make_event(song, listener, COMPLETE, on=days_ago(1))
    api_client.force_authenticate(listener)

    assert titles(api_client.get(TRENDING)) == [f"T{i:02}" for i in range(11, 1, -1)]


def like(song, *users) -> None:
    SongLike.objects.bulk_create(SongLike(song=song, user=user) for user in users)


def test_trending_breaks_play_ties_by_likes(
    api_client, listener, musician, other_musician, make_song, make_event
):
    older, newer, liked_most = (make_song(musician, t) for t in ("Older", "Newer", "Liked"))
    for song in (older, newer, liked_most):
        make_event(song, listener, COMPLETE, on=days_ago(1))
    like(newer, listener)
    like(liked_most, listener, other_musician)
    api_client.force_authenticate(listener)

    # Same plays: more likes first; equal likes (Older has none) fall back to oldest.
    assert titles(api_client.get(TRENDING)) == ["Liked", "Newer", "Older"]


def test_trending_likes_never_outrank_plays(
    api_client, listener, musician, other_musician, make_song, make_event
):
    played, liked = make_song(musician, "Played"), make_song(musician, "Liked")
    for _ in range(2):
        make_event(played, listener, COMPLETE, on=days_ago(1))
    make_event(liked, listener, COMPLETE, on=days_ago(1))
    like(liked, listener, musician, other_musician)
    api_client.force_authenticate(listener)

    # Likes only break ties and must not multiply the counted plays.
    assert titles(api_client.get(TRENDING)) == ["Played", "Liked"]


def test_trending_query_count_does_not_grow_with_likes(
    api_client,
    listener,
    musician,
    other_musician,
    make_song,
    make_event,
    django_assert_max_num_queries,
):
    for i in range(5):
        song = make_song(musician, f"S{i}")
        make_event(song, listener, COMPLETE, on=days_ago(1))
        like(song, listener, other_musician)
    api_client.force_authenticate(listener)

    with django_assert_max_num_queries(3):  # session user + trending
        assert api_client.get(TRENDING).status_code == 200


def test_trending_reveals_no_listeners(api_client, listener, week):
    api_client.force_authenticate(listener)

    response = api_client.get(TRENDING)

    assert listener.username not in response.content.decode()
    # Only the song card: the artist is public, listeners never appear.
    assert all(set(song["artist"]) == {"id", "username"} for song in response.json())
    assert all("listeners" not in song and "user" not in song for song in response.json())


# --- Listening history ------------------------------------------------------------


def test_history_lists_every_listen_newest_first(
    api_client, listener, musician, make_song, make_event
):
    a, b = make_song(musician, "A"), make_song(musician, "B")
    for song, hour in ((a, 9), (b, 10), (a, 11)):
        at(make_event(song, listener, PLAY), local(days_ago(1), hour))
    make_event(a, listener, COMPLETE)  # ends a listen; not a new one
    make_event(a, musician, PLAY)  # someone else's listen
    api_client.force_authenticate(listener)

    data = api_client.get(HISTORY).json()

    assert [item["song"]["title"] for item in data["results"]] == ["A", "B", "A"]
    assert set(data["results"][0]) == {"id", "played_at", "context", "song"}


def test_history_is_cursor_paginated(api_client, listener, musician, make_song, make_event):
    song = make_song(musician)
    for i in range(25):
        at(make_event(song, listener, PLAY), local(days_ago(1), 0) + timedelta(minutes=i))
    api_client.force_authenticate(listener)

    first = api_client.get(HISTORY).json()
    second = api_client.get(first["next"]).json()

    assert len(first["results"]) == 20
    assert len(second["results"]) == 5
    assert second["next"] is None
    ids = [item["id"] for item in first["results"] + second["results"]]
    assert len(set(ids)) == 25


def test_history_shows_room_context(api_client, listener, musician, make_song, make_event):
    from apps.rooms.models import Room

    room = Room.objects.create(name="Night", host=musician)
    make_event(make_song(musician), listener, PLAY, room=room)
    api_client.force_authenticate(listener)

    assert api_client.get(HISTORY).json()["results"][0]["context"] == "room"


# --- Authentication (NFR-02) ------------------------------------------------------


@pytest.mark.parametrize("url", [RECENT, TRENDING, HISTORY])
def test_discovery_requires_login(api_client, url):
    assert api_client.get(url).status_code == 401


@pytest.mark.parametrize("url", [RECENT, HISTORY])
def test_new_user_gets_empty_lists(api_client, listener, url):
    api_client.force_authenticate(listener)
    data = api_client.get(url).json()
    assert (data["results"] if isinstance(data, dict) else data) == []
