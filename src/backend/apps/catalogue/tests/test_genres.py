"""
Several genres per song, picked from a fixed list (no free text, so no
misspellings): the API field, the genre list, filtering and search.
"""
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError

from apps.catalogue.models import Genre, Song
from apps.catalogue.serializers import MAX_GENRES_PER_SONG

pytestmark = pytest.mark.django_db

SONGS = "/api/catalogue/songs/"
GENRES = "/api/catalogue/genres/"
SEARCH = "/api/search/"


def song(artist, title, genres=(), is_published=True):
    audio = SimpleUploadedFile("t.mp3", b"\x00", content_type="audio/mpeg")
    created = Song.objects.create(
        artist=artist,
        title=title,
        audio_file=audio,
        is_published=is_published,
        rights_confirmed=is_published,
    )
    created.genres.set([Genre.objects.get(name__iexact=name) for name in genres])
    return created


def titles(response):
    assert response.status_code == 200, response.content
    return sorted(item["title"] for item in response.json()["results"])


def edit(api_client, track, data):
    return api_client.patch(f"{SONGS}{track.id}/", data, format="json")


# --------------------------------------------------------------------------
# The fixed list
# --------------------------------------------------------------------------
class TestGenreList:
    def test_default_genres_are_seeded(self):
        names = set(Genre.objects.values_list("name", flat=True))
        assert {"Pop", "Rock", "Jazz", "Hip-Hop", "R&B", "Electronic"} <= names

    def test_anyone_can_list_every_genre_sorted(self, api_client):
        response = api_client.get(GENRES)
        assert response.status_code == 200
        names = [item["name"] for item in response.json()]
        assert names == sorted(names)
        assert set(names) == set(Genre.objects.values_list("name", flat=True))
        assert set(response.json()[0]) == {"id", "name"}

    def test_list_is_read_only(self, api_client, platform_admin):
        api_client.force_authenticate(platform_admin)
        assert api_client.post(GENRES, {"name": "Polka"}, format="json").status_code == 405

    def test_names_are_unique_ignoring_case(self):
        with pytest.raises(IntegrityError):
            Genre.objects.create(name="jazz")


# --------------------------------------------------------------------------
# Song.genres in the API
# --------------------------------------------------------------------------
class TestSongGenres:
    def test_song_has_several_genres(self, api_client, musician):
        track = song(musician, "Mix", ["Soul", "Jazz"])
        body = api_client.get(f"{SONGS}{track.id}/").json()
        assert body["genres"] == ["Jazz", "Soul"]
        assert "genre" not in body

    def test_song_without_genres_is_an_empty_list(self, api_client, musician):
        track = song(musician, "Plain")
        assert api_client.get(f"{SONGS}{track.id}/").json()["genres"] == []

    def test_owner_sets_genres_by_name_any_case(self, api_client, musician):
        track = song(musician, "Mix")
        api_client.force_authenticate(musician)
        response = edit(api_client, track, {"genres": ["rock", " INDIE "]})
        assert response.status_code == 200, response.json()
        assert response.json()["genres"] == ["Indie", "Rock"]

    def test_repeated_genre_is_kept_once(self, api_client, musician):
        track = song(musician, "Mix")
        api_client.force_authenticate(musician)
        response = edit(api_client, track, {"genres": ["Jazz", "jazz"]})
        assert response.json()["genres"] == ["Jazz"]

    def test_misspelled_genre_is_rejected(self, api_client, musician):
        track = song(musician, "Mix", ["Jazz"])
        api_client.force_authenticate(musician)
        response = edit(api_client, track, {"genres": ["Rock", "Jaz"]})
        assert response.status_code == 400
        assert "Jaz" in str(response.json()["error"]["fields"]["genres"])
        assert not Genre.objects.filter(name__iexact="jaz").exists()
        assert list(track.genres.values_list("name", flat=True)) == ["Jazz"]

    def test_genres_must_be_a_list_of_names(self, api_client, musician):
        track = song(musician, "Mix")
        api_client.force_authenticate(musician)
        assert edit(api_client, track, {"genres": [5]}).status_code == 400

    def test_too_many_genres_are_rejected(self, api_client, musician):
        track = song(musician, "Mix")
        api_client.force_authenticate(musician)
        names = list(Genre.objects.values_list("name", flat=True)[: MAX_GENRES_PER_SONG + 1])
        assert edit(api_client, track, {"genres": names}).status_code == 400

    def test_empty_list_clears_genres(self, api_client, musician):
        track = song(musician, "Mix", ["Jazz"])
        api_client.force_authenticate(musician)
        assert edit(api_client, track, {"genres": []}).json()["genres"] == []

    def test_editing_other_fields_keeps_genres(self, api_client, musician):
        track = song(musician, "Mix", ["Jazz"])
        api_client.force_authenticate(musician)
        assert edit(api_client, track, {"title": "New"}).json()["genres"] == ["Jazz"]


# --------------------------------------------------------------------------
# Filtering, browsing and search
# --------------------------------------------------------------------------
class TestFindingByGenre:
    def test_filter_finds_song_by_any_of_its_genres(self, api_client, musician):
        song(musician, "Both", ["Jazz", "Soul"])
        song(musician, "Jazz only", ["Jazz"])
        assert titles(api_client.get(SONGS, {"genre": "soul"})) == ["Both"]
        assert titles(api_client.get(SONGS, {"genre": "JAZZ"})) == ["Both", "Jazz only"]

    def test_browse_genres_lists_each_genre_once(self, api_client, musician):
        song(musician, "A", ["Jazz", "Soul"])
        song(musician, "B", ["Jazz"])
        song(musician, "Draft", ["Metal"], is_published=False)
        assert api_client.get(f"{SONGS}genres/").json() == ["Jazz", "Soul"]

    def test_list_search_matches_genre_without_duplicates(self, api_client, musician):
        song(musician, "Fusion", ["Rock", "Indie"])  # "Indie" and "Rock" can't double it
        response = api_client.get(SONGS, {"search": "rock"})
        assert titles(response) == ["Fusion"]
        assert response.json()["count"] == 1

    def test_combined_search_words_can_match_different_genres(self, api_client, musician):
        song(musician, "Fusion", ["Jazz", "Soul"])
        song(musician, "Smooth", ["Jazz"])
        body = api_client.get(SEARCH, {"q": "jazz soul"}).json()
        assert [row["title"] for row in body["songs"]["results"]] == ["Fusion"]
        assert body["songs"]["results"][0]["genres"] == ["Jazz", "Soul"]

    def test_list_query_count_does_not_grow_with_genres(
        self, api_client, musician, django_assert_max_num_queries
    ):
        for i in range(10):
            song(musician, f"S{i}", ["Jazz", "Soul", "Funk"])
        with django_assert_max_num_queries(3):  # count + page + genres
            api_client.get(SONGS)
