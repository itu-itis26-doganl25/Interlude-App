"""
Popular genres for the search page: genres with published songs, ordered by counted
plays (FR-36 rule) in the last 30 days, then by published song count, then by name.
The API sends only the name and song count: play counts stay private (FR-39), so the
ordering tests read them from discovery.popular_genres() instead.
"""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.analytics import discovery
from apps.analytics.models import ListeningEvent
from apps.catalogue.models import Genre

pytestmark = pytest.mark.django_db

POPULAR_GENRES = reverse("analytics:popular-genres")
PLAY = ListeningEvent.EventType.PLAY
SKIP = ListeningEvent.EventType.SKIP
COMPLETE = ListeningEvent.EventType.COMPLETE


def days_ago(n: int):
    return timezone.localdate() - timedelta(days=n)


def genre(name: str) -> Genre:
    """The seeded genre with this name, or a new one."""
    return Genre.objects.filter(name__iexact=name).first() or Genre.objects.create(name=name)


@pytest.fixture
def song_in(musician, make_song):
    def _make(genre_name: str, title: str = "Track", published: bool = True):
        song = make_song(musician, title, published=published)
        song.genres.add(genre(genre_name))
        return song

    return _make


def names(response) -> list[str]:
    return [item["name"] for item in response.data]


def plays() -> dict[str, int]:
    """Each listed genre's counted plays, as the ranking sees them."""
    return {g.name: g.plays for g in discovery.popular_genres()}


def test_requires_login(api_client):
    assert api_client.get(POPULAR_GENRES).status_code == 401


def test_only_genres_with_published_songs(api_client, listener, song_in):
    song_in("Jazz")
    song_in("Rock", published=False)
    api_client.force_authenticate(listener)

    response = api_client.get(POPULAR_GENRES)

    assert response.status_code == 200
    assert names(response) == ["Jazz"]
    assert response.data[0] == {"name": "Jazz", "song_count": 1}


def test_most_played_first(api_client, listener, song_in, make_event):
    jazz, rock = song_in("Jazz"), song_in("Rock")
    song_in("Pop", "One")
    song_in("Pop", "Two")  # more songs, but no plays
    for _ in range(3):
        make_event(rock, listener, COMPLETE, on=days_ago(1))
    make_event(jazz, listener, COMPLETE, on=days_ago(2))
    api_client.force_authenticate(listener)

    response = api_client.get(POPULAR_GENRES)

    assert names(response) == ["Rock", "Jazz", "Pop"]
    assert plays() == {"Rock": 3, "Jazz": 1, "Pop": 0}


def test_play_counts_are_never_sent(api_client, other_musician, song_in, make_event):
    """FR-39: with one song in a genre, its plays would be that musician's own figure."""
    solo = song_in("Jazz")
    for _ in range(4):
        make_event(solo, other_musician, COMPLETE, on=days_ago(1))
    api_client.force_authenticate(other_musician)

    response = api_client.get(POPULAR_GENRES)

    assert response.data == [{"name": "Jazz", "song_count": 1}]
    assert plays() == {"Jazz": 4}  # still used for the order


def test_only_counted_plays_in_the_last_30_days(api_client, listener, song_in, make_event):
    jazz, rock = song_in("Jazz"), song_in("Rock")
    make_event(jazz, listener, COMPLETE, on=days_ago(1))
    # Rock: none of these count (too old, too short, or just a start).
    make_event(rock, listener, COMPLETE, on=days_ago(31))
    make_event(rock, listener, SKIP, on=days_ago(1), position=10)
    make_event(rock, listener, PLAY, on=days_ago(1))
    make_event(rock, listener, SKIP, on=days_ago(1), position=45)  # counts: 30 s or more
    make_event(rock, listener, PLAY, on=days_ago(1))

    assert plays() == {"Jazz": 1, "Rock": 1}


def test_plays_of_unpublished_songs_do_not_count(api_client, listener, song_in, make_event):
    song_in("Jazz")
    hidden = song_in("Jazz", "Hidden", published=False)
    for _ in range(5):
        make_event(hidden, listener, COMPLETE, on=days_ago(1))

    assert plays() == {"Jazz": 0}
    api_client.force_authenticate(listener)
    assert api_client.get(POPULAR_GENRES).data == [{"name": "Jazz", "song_count": 1}]


def test_ties_by_song_count_then_name(api_client, listener, song_in):
    song_in("Rock", "A")
    song_in("Rock", "B")
    song_in("Pop")
    song_in("Jazz")
    api_client.force_authenticate(listener)

    assert names(api_client.get(POPULAR_GENRES)) == ["Rock", "Jazz", "Pop"]


def test_song_in_two_genres_counts_for_both(api_client, listener, song_in, make_event):
    song = song_in("Jazz")
    song.genres.add(genre("Soul"))
    make_event(song, listener, COMPLETE, on=days_ago(1))

    assert plays() == {"Jazz": 1, "Soul": 1}


def test_limited_to_12(api_client, listener, song_in):
    for i in range(14):
        song_in(f"Genre {i:02}")
    api_client.force_authenticate(listener)

    assert len(api_client.get(POPULAR_GENRES).data) == 12
