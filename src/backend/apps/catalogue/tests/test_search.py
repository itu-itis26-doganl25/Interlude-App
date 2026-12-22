"""Search, filtering, sorting and pagination tests (WBS-7.1)."""
import time

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.accounts.models import User
from apps.catalogue.models import Album, Genre, Song

pytestmark = pytest.mark.django_db

SONGS = "/api/catalogue/songs/"
ALBUMS = "/api/catalogue/albums/"


def song(artist, title, genres=(), **kwargs):
    kwargs.setdefault("is_published", True)
    kwargs.setdefault("rights_confirmed", kwargs["is_published"])
    audio = SimpleUploadedFile("t.mp3", b"\x00", content_type="audio/mpeg")
    created = Song.objects.create(artist=artist, title=title, audio_file=audio, **kwargs)
    created.genres.set([Genre.objects.get(name__iexact=name) for name in genres])
    return created


def album(artist, title, **kwargs):
    """An album with one published song: albums without one are not listed."""
    created = Album.objects.create(title=title, artist=artist, **kwargs)
    song(artist, f"{title} track", album=created)
    return created


def titles(response):
    assert response.status_code == 200, response.content
    return [item["title"] for item in response.json()["results"]]


@pytest.fixture
def catalogue(musician, other_musician):
    """A small catalogue: two artists, one album, mixed genres, one draft."""
    album = Album.objects.create(title="Night Drive", artist=musician)
    return {
        "album": album,
        "blue": song(musician, "Blue Hour", genres=["Jazz"], album=album, track_number=1),
        "red": song(musician, "Red Lights", genres=["rock"], album=album, track_number=2),
        "sun": song(other_musician, "Sunrise", genres=["jazz"]),
        "draft": song(musician, "Blue Draft", genres=["jazz"], is_published=False),
    }


# --------------------------------------------------------------------------
# Search
# --------------------------------------------------------------------------
class TestSongSearch:
    def test_search_by_title_ignores_case(self, api_client, catalogue):
        assert titles(api_client.get(SONGS, {"search": "blue"})) == ["Blue Hour"]

    def test_search_by_artist_name(self, api_client, catalogue, other_musician):
        result = titles(api_client.get(SONGS, {"search": other_musician.username}))
        assert result == ["Sunrise"]

    def test_search_by_album_title(self, api_client, catalogue):
        result = titles(api_client.get(SONGS, {"search": "night drive", "ordering": "title"}))
        assert result == ["Blue Hour", "Red Lights"]

    def test_search_with_no_match_is_empty(self, api_client, catalogue):
        assert titles(api_client.get(SONGS, {"search": "zzz"})) == []

    def test_drafts_never_appear_in_search_for_others(self, api_client, catalogue, listener):
        api_client.force_authenticate(listener)
        assert "Blue Draft" not in titles(api_client.get(SONGS, {"search": "blue"}))

    def test_owner_finds_own_draft(self, api_client, catalogue, musician):
        api_client.force_authenticate(musician)
        result = titles(api_client.get(SONGS, {"search": "blue", "ordering": "title"}))
        assert result == ["Blue Draft", "Blue Hour"]

    def test_search_by_genre(self, api_client, catalogue):
        result = titles(api_client.get(SONGS, {"search": "JAZZ", "ordering": "title"}))
        assert result == ["Blue Hour", "Sunrise"]


# --------------------------------------------------------------------------
# Filters
# --------------------------------------------------------------------------
class TestSongFilters:
    def test_filter_by_genre_ignores_case(self, api_client, catalogue):
        result = titles(api_client.get(SONGS, {"genre": "JAZZ", "ordering": "title"}))
        assert result == ["Blue Hour", "Sunrise"]

    def test_filter_by_artist(self, api_client, catalogue, other_musician):
        assert titles(api_client.get(SONGS, {"artist": other_musician.id})) == ["Sunrise"]

    def test_filter_by_album(self, api_client, catalogue):
        result = titles(
            api_client.get(SONGS, {"album": catalogue["album"].id, "ordering": "title"})
        )
        assert result == ["Blue Hour", "Red Lights"]

    def test_filters_and_search_combine(self, api_client, catalogue):
        assert titles(api_client.get(SONGS, {"genre": "jazz", "search": "sun"})) == ["Sunrise"]

    def test_invalid_filter_value_is_rejected(self, api_client, catalogue):
        assert api_client.get(SONGS, {"artist": "abc"}).status_code == 400

    def test_is_published_filter_cannot_reveal_others_drafts(
        self, api_client, catalogue, listener
    ):
        api_client.force_authenticate(listener)
        assert titles(api_client.get(SONGS, {"is_published": "false"})) == []

    def test_studio_can_list_only_drafts(self, api_client, catalogue, musician):
        api_client.force_authenticate(musician)
        result = titles(api_client.get(f"{SONGS}mine/", {"is_published": "false"}))
        assert result == ["Blue Draft"]

    def test_mine_supports_search(self, api_client, catalogue, musician):
        api_client.force_authenticate(musician)
        assert titles(api_client.get(f"{SONGS}mine/", {"search": "red"})) == ["Red Lights"]


# --------------------------------------------------------------------------
# Sorting and pagination
# --------------------------------------------------------------------------
class TestOrderingAndPagination:
    def test_search_lists_titles_starting_with_it_first(self, api_client, musician, other_musician):
        song(musician, "Bored")              # contains "re"
        song(musician, "Remedy")             # starts with "re"
        rebirth = Album.objects.create(title="Rebirth", artist=other_musician)
        song(other_musician, "Alone", album=rebirth)  # only the album matches
        song(musician, "Red Lights")         # starts with "re"
        song(musician, "Free")               # contains "re"
        # Starts with, then contains, then other matches (album); A-Z within each.
        assert titles(api_client.get(SONGS, {"search": "re", "ordering": "title"})) == [
            "Red Lights", "Remedy", "Bored", "Free", "Alone",
        ]

    def test_search_ranking_keeps_the_chosen_order_within_each_group(self, api_client, musician):
        song(musician, "Rest")
        song(musician, "Restless")
        song(musician, "Fresh")
        # Default newest first, still after the ranking.
        assert titles(api_client.get(SONGS, {"search": "re"})) == ["Restless", "Rest", "Fresh"]

    def test_default_order_is_newest_first(self, api_client, catalogue):
        assert titles(api_client.get(SONGS)) == ["Sunrise", "Red Lights", "Blue Hour"]

    def test_order_by_title(self, api_client, catalogue):
        assert titles(api_client.get(SONGS, {"ordering": "title"})) == [
            "Blue Hour", "Red Lights", "Sunrise",
        ]
        assert titles(api_client.get(SONGS, {"ordering": "-title"})) == [
            "Sunrise", "Red Lights", "Blue Hour",
        ]

    def test_order_by_popularity_counts_plays_like_trending(self, api_client, catalogue, listener):
        from apps.analytics.models import ListeningEvent

        kind = ListeningEvent.EventType

        def plays(song, *events):
            for event_type, seconds in events:
                ListeningEvent.objects.create(
                    user=listener, song=song, event_type=event_type, position_seconds=seconds
                )

        plays(catalogue["blue"], (kind.COMPLETE, 200), (kind.COMPLETE, 200))
        # A skip after 30 s counts; a quick skip and a bare "play" start do not.
        plays(catalogue["sun"], (kind.SKIP, 45), (kind.SKIP, 5), (kind.PLAY, 0), (kind.PLAY, 0))
        plays(catalogue["draft"], *[(kind.COMPLETE, 200)] * 5)  # unpublished: never listed

        # Red Lights has no plays; equal counts fall back to newest first.
        assert titles(api_client.get(SONGS, {"ordering": "-play_count"})) == [
            "Blue Hour", "Sunrise", "Red Lights",
        ]

    def test_unknown_ordering_field_is_ignored(self, api_client, catalogue):
        response = api_client.get(SONGS, {"ordering": "audio_file"})
        assert titles(response) == ["Sunrise", "Red Lights", "Blue Hour"]

    def test_shuffle_is_random_looking_and_stable_for_one_seed(self, api_client, musician):
        for i in range(40):
            song(musician, f"Song {i:02}")
        def order(seed, page=1):
            query = {"ordering": "shuffle", "seed": seed, "page": page, "page_size": 20}
            return titles(api_client.get(SONGS, query))

        first = order(7) + order(7, page=2)
        assert sorted(first) == [f"Song {i:02}" for i in range(40)]  # every song once
        assert first != sorted(first) and first != sorted(first, reverse=True)
        assert order(7) == first[:20]  # same seed, same order
        assert order(8) + order(8, page=2) != first  # a new seed reshuffles

    def test_shuffle_without_a_seed_still_works(self, api_client, catalogue):
        response = api_client.get(SONGS, {"ordering": "shuffle", "seed": "abc"})
        assert response.status_code == 200
        assert sorted(titles(response)) == ["Blue Hour", "Red Lights", "Sunrise"]

    def test_client_chooses_page_size(self, api_client, musician):
        for i in range(30):
            song(musician, f"Song {i}")
        body = api_client.get(SONGS, {"page_size": 25}).json()
        assert body["count"] == 30 and len(body["results"]) == 25

    def test_page_size_is_capped(self, api_client, musician):
        for i in range(105):
            song(musician, f"Song {i}")
        body = api_client.get(SONGS, {"page_size": 1000}).json()
        assert len(body["results"]) == 100

    def test_pages_never_repeat_or_skip_songs_with_equal_titles(self, api_client, musician):
        for _ in range(7):
            song(musician, "Same title")
        seen = []
        for page in (1, 2, 3):
            body = api_client.get(SONGS, {"ordering": "title", "page_size": 3, "page": page})
            seen += [item["id"] for item in body.json()["results"]]
        assert len(seen) == 7 and len(set(seen)) == 7


# --------------------------------------------------------------------------
# Albums
# --------------------------------------------------------------------------
class TestAlbumSearch:
    def test_search_albums_by_title_and_artist(self, api_client, musician, other_musician):
        album(musician, "Live in Izmir")
        album(other_musician, "Studio Days")
        assert titles(api_client.get(ALBUMS, {"search": "live"})) == ["Live in Izmir"]
        result = titles(api_client.get(ALBUMS, {"search": other_musician.username}))
        assert result == ["Studio Days"]

    def test_filter_albums_by_artist(self, api_client, musician, other_musician):
        album(musician, "Mine")
        album(other_musician, "Theirs")
        assert titles(api_client.get(ALBUMS, {"artist": musician.id})) == ["Mine"]

    def test_order_albums_by_release_date(self, api_client, musician):
        album(musician, "Old", release_date="2020-01-01")
        album(musician, "New", release_date="2026-01-01")
        result = titles(api_client.get(ALBUMS, {"ordering": "-release_date"}))
        assert result == ["New", "Old"]


# --------------------------------------------------------------------------
# Genres list and performance
# --------------------------------------------------------------------------
def test_genres_lists_published_genres_once(api_client, catalogue):
    response = api_client.get(f"{SONGS}genres/")
    assert response.status_code == 200
    assert response.json() == ["Jazz", "Rock"]


def test_genres_hides_genres_that_only_have_drafts(api_client, musician):
    song(musician, "Secret", genres=["ambient"], is_published=False)
    assert api_client.get(f"{SONGS}genres/").json() == []


def test_search_query_count_does_not_grow(api_client, musician, django_assert_max_num_queries):
    album = Album.objects.create(title="Big", artist=musician)
    for i in range(30):
        song(musician, f"Track {i}", album=album, track_number=i + 1, genres=["pop"])
    with django_assert_max_num_queries(3):
        api_client.get(SONGS, {"search": "track", "genre": "pop", "ordering": "title"})


def test_search_responds_under_500ms_with_demo_sized_catalogue(api_client, musician):
    """Plan NFR: catalogue/search responses < 500 ms under demo load."""
    artists = [
        User.objects.create_user(
            username=f"band{i}", email=f"band{i}@example.com", role=User.Role.MUSICIAN
        )
        for i in range(10)
    ]
    for i in range(300):
        song(artists[i % 10], f"Track {i}", genres=[["pop", "rock", "jazz"][i % 3]])
    start = time.perf_counter()
    response = api_client.get(SONGS, {"search": "track 1", "genre": "rock"})
    elapsed = time.perf_counter() - start
    assert response.status_code == 200
    assert elapsed < 0.5, f"search took {elapsed:.3f}s"
