"""Song likes API tests (social features): like, unlike, liked library, counts."""
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from django.db import IntegrityError

from apps.catalogue.models import Album, Song, SongLike

pytestmark = pytest.mark.django_db

SONGS = "/api/catalogue/songs/"
LIKED = f"{SONGS}liked/"


def like_url(song):
    return f"{SONGS}{song.id}/like/"


def make_song(artist, title="Song", **kwargs):
    kwargs.setdefault("is_published", True)
    kwargs.setdefault("rights_confirmed", kwargs["is_published"])
    audio = SimpleUploadedFile("t.mp3", b"\x00", content_type="audio/mpeg")
    return Song.objects.create(artist=artist, title=title, audio_file=audio, **kwargs)


# --------------------------------------------------------------------------
# Like / unlike
# --------------------------------------------------------------------------
class TestLike:
    def test_listener_can_like_a_published_song(self, api_client, listener, musician):
        song = make_song(musician)
        api_client.force_authenticate(listener)
        response = api_client.post(like_url(song))
        assert response.status_code == 201
        assert response.json() == {"liked": True, "like_count": 1}
        assert SongLike.objects.filter(user=listener, song=song).exists()

    def test_liking_twice_keeps_one_like(self, api_client, listener, musician):
        song = make_song(musician)
        api_client.force_authenticate(listener)
        api_client.post(like_url(song))
        response = api_client.post(like_url(song))
        assert response.status_code == 200
        assert response.json() == {"liked": True, "like_count": 1}
        assert SongLike.objects.count() == 1

    def test_musician_can_like_songs_too(self, api_client, musician, other_musician):
        song = make_song(other_musician)
        api_client.force_authenticate(musician)
        assert api_client.post(like_url(song)).status_code == 201

    def test_anonymous_cannot_like(self, api_client, musician):
        song = make_song(musician)
        assert api_client.post(like_url(song)).status_code == 401
        assert not SongLike.objects.exists()

    def test_someone_elses_draft_is_not_found(self, api_client, listener, musician):
        draft = make_song(musician, is_published=False)
        api_client.force_authenticate(listener)
        assert api_client.post(like_url(draft)).status_code == 404

    def test_own_draft_cannot_be_liked(self, api_client, musician):
        draft = make_song(musician, is_published=False)
        api_client.force_authenticate(musician)
        response = api_client.post(like_url(draft))
        assert response.status_code == 400
        assert not SongLike.objects.exists()

    def test_missing_song_is_not_found(self, api_client, listener):
        api_client.force_authenticate(listener)
        assert api_client.post(f"{SONGS}999999/like/").status_code == 404

    def test_get_is_not_allowed(self, api_client, listener, musician):
        song = make_song(musician)
        api_client.force_authenticate(listener)
        assert api_client.get(like_url(song)).status_code == 405


class TestUnlike:
    def test_unlike_removes_the_like(self, api_client, listener, other_musician, musician):
        song = make_song(musician)
        SongLike.objects.create(user=listener, song=song)
        SongLike.objects.create(user=other_musician, song=song)
        api_client.force_authenticate(listener)
        response = api_client.delete(like_url(song))
        assert response.status_code == 200
        assert response.json() == {"liked": False, "like_count": 1}
        assert not SongLike.objects.filter(user=listener).exists()

    def test_unliking_a_song_you_never_liked_is_fine(self, api_client, listener, musician):
        song = make_song(musician)
        api_client.force_authenticate(listener)
        response = api_client.delete(like_url(song))
        assert response.status_code == 200
        assert response.json() == {"liked": False, "like_count": 0}

    def test_anonymous_cannot_unlike(self, api_client, listener, musician):
        song = make_song(musician)
        SongLike.objects.create(user=listener, song=song)
        assert api_client.delete(like_url(song)).status_code == 401
        assert SongLike.objects.count() == 1


# --------------------------------------------------------------------------
# like_count / is_liked on song responses
# --------------------------------------------------------------------------
class TestSongFields:
    def test_list_shows_count_and_own_like(self, api_client, listener, musician, other_musician):
        liked = make_song(musician, "Liked")
        make_song(musician, "Not liked")
        SongLike.objects.create(user=listener, song=liked)
        SongLike.objects.create(user=other_musician, song=liked)
        api_client.force_authenticate(listener)
        body = {s["title"]: s for s in api_client.get(SONGS).json()["results"]}
        assert body["Liked"]["like_count"] == 2
        assert body["Liked"]["is_liked"] is True
        assert body["Not liked"]["like_count"] == 0
        assert body["Not liked"]["is_liked"] is False

    def test_anonymous_sees_count_but_not_liked(self, api_client, listener, musician):
        song = make_song(musician)
        SongLike.objects.create(user=listener, song=song)
        body = api_client.get(f"{SONGS}{song.id}/").json()
        assert body["like_count"] == 1
        assert body["is_liked"] is False

    def test_album_detail_songs_include_like_fields(self, api_client, listener, musician):
        album = Album.objects.create(title="LP", artist=musician)
        song = make_song(musician, album=album, track_number=1)
        SongLike.objects.create(user=listener, song=song)
        api_client.force_authenticate(listener)
        songs = api_client.get(f"/api/catalogue/albums/{album.id}/").json()["songs"]
        assert songs[0]["like_count"] == 1
        assert songs[0]["is_liked"] is True

    def test_like_fields_are_read_only(self, api_client, musician):
        song = make_song(musician)
        api_client.force_authenticate(musician)
        response = api_client.patch(
            f"{SONGS}{song.id}/", {"like_count": 99, "is_liked": True}, format="json"
        )
        assert response.status_code == 200
        assert response.json()["like_count"] == 0
        assert response.json()["is_liked"] is False

    def test_list_query_count_does_not_grow_with_likes(
        self, api_client, listener, musician, django_assert_max_num_queries
    ):
        for i in range(10):
            SongLike.objects.create(user=listener, song=make_song(musician, f"S{i}"))
        api_client.force_authenticate(listener)
        with django_assert_max_num_queries(3):
            api_client.get(SONGS)


# --------------------------------------------------------------------------
# Liked songs library
# --------------------------------------------------------------------------
class TestLikedList:
    def test_lists_only_my_likes_newest_first(
        self, api_client, listener, other_musician, musician
    ):
        first = make_song(musician, "First")
        second = make_song(musician, "Second")
        make_song(musician, "Someone else's like")
        api_client.force_authenticate(listener)
        api_client.post(like_url(first))
        api_client.post(like_url(second))
        SongLike.objects.create(
            user=other_musician, song=Song.objects.get(title="Someone else's like")
        )
        body = api_client.get(LIKED).json()
        assert body["count"] == 2
        assert [s["title"] for s in body["results"]] == ["Second", "First"]
        assert all(s["is_liked"] for s in body["results"])

    def test_requires_login(self, api_client):
        assert api_client.get(LIKED).status_code == 401

    def test_unpublished_songs_drop_out(self, api_client, listener, musician):
        song = make_song(musician)
        SongLike.objects.create(user=listener, song=song)
        Song.objects.filter(pk=song.pk).update(is_published=False)
        api_client.force_authenticate(listener)
        assert api_client.get(LIKED).json()["count"] == 0

    def test_search_within_liked(self, api_client, listener, musician):
        for title in ("Blue Hour", "Red Lights"):
            SongLike.objects.create(user=listener, song=make_song(musician, title))
        api_client.force_authenticate(listener)
        body = api_client.get(LIKED, {"search": "blue"}).json()
        assert [s["title"] for s in body["results"]] == ["Blue Hour"]


# --------------------------------------------------------------------------
# Model
# --------------------------------------------------------------------------
def test_database_allows_one_like_per_user_and_song(listener, musician):
    song = make_song(musician)
    SongLike.objects.create(user=listener, song=song)
    with pytest.raises(IntegrityError):
        SongLike.objects.create(user=listener, song=song)


def test_deleting_a_song_deletes_its_likes(listener, musician):
    song = make_song(musician)
    SongLike.objects.create(user=listener, song=song)
    song.delete()
    assert not SongLike.objects.exists()
