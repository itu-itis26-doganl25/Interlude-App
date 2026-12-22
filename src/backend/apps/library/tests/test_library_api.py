"""Library API tests: saved albums, saved playlists of others, the overview."""
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.accounts.models import User
from apps.catalogue.models import Album, Song, SongLike
from apps.library.models import SavedAlbum, SavedArtistPlaylist, SavedPlaylist
from apps.playlists.models import Playlist, PlaylistItem
from apps.profiles.models import Follow

pytestmark = pytest.mark.django_db

LIBRARY = "/api/library/"
SONGS = f"{LIBRARY}songs/"
ALBUMS = f"{LIBRARY}albums/"
PLAYLISTS = f"{LIBRARY}playlists/"
ARTIST_PLAYLISTS = f"{LIBRARY}artist-playlists/"


def song(artist, title="Song", album=None, is_published=True, track_number=None):
    audio = SimpleUploadedFile("t.mp3", b"\x00", content_type="audio/mpeg")
    return Song.objects.create(
        artist=artist,
        title=title,
        album=album,
        track_number=track_number,
        audio_file=audio,
        is_published=is_published,
        rights_confirmed=is_published,
    )


def album(artist, title="LP", published_songs=1):
    created = Album.objects.create(title=title, artist=artist)
    for i in range(published_songs):
        song(artist, f"{title} {i}", album=created, track_number=i + 1)
    return created


def playlist(owner, name="Mix", public=True, songs=()):
    """Public (anyone logged in can open and save it) unless `public=False`."""
    created = Playlist.objects.create(owner=owner, name=name, is_public=public)
    for position, track in enumerate(songs):
        PlaylistItem.objects.create(playlist=created, song=track, position=position)
    return created


def results(response):
    assert response.status_code == 200, response.content
    return response.json()["results"]


def names(rows, key="title"):
    return [row[key] for row in rows]


@pytest.fixture
def listener_client(api_client, listener):
    api_client.force_authenticate(listener)
    return api_client


# --------------------------------------------------------------------------
# Saved albums
# --------------------------------------------------------------------------
class TestSavedAlbums:
    def test_save_then_save_again_keeps_one(self, listener_client, listener, musician):
        lp = album(musician, published_songs=2)
        first = listener_client.post(f"{ALBUMS}{lp.id}/")
        again = listener_client.post(f"{ALBUMS}{lp.id}/")
        assert (first.status_code, first.json()) == (201, {"saved": True})
        assert (again.status_code, again.json()) == (200, {"saved": True})
        assert SavedAlbum.objects.filter(user=listener, album=lp).count() == 1

    def test_saved_album_is_listed_with_album_fields(self, listener_client, musician):
        lp = album(musician, "Night Drive", published_songs=2)
        listener_client.post(f"{ALBUMS}{lp.id}/")
        row = results(listener_client.get(ALBUMS))[0]
        assert row["id"] == lp.id
        assert row["title"] == "Night Drive"
        assert row["artist"]["id"] == musician.id
        assert row["song_count"] == 2
        assert row["saved_at"]

    def test_newest_save_first(self, listener_client, musician):
        first, second = album(musician, "First"), album(musician, "Second")
        listener_client.post(f"{ALBUMS}{first.id}/")
        listener_client.post(f"{ALBUMS}{second.id}/")
        assert names(results(listener_client.get(ALBUMS))) == ["Second", "First"]

    def test_album_of_only_drafts_cannot_be_saved(self, listener_client, musician):
        drafts = Album.objects.create(title="Secret", artist=musician)
        song(musician, album=drafts, is_published=False)
        assert listener_client.post(f"{ALBUMS}{drafts.id}/").status_code == 404
        assert listener_client.post(f"{ALBUMS}999999/").status_code == 404

    def test_musician_can_save_own_album_of_drafts(self, api_client, musician):
        drafts = Album.objects.create(title="WIP", artist=musician)
        song(musician, album=drafts, is_published=False)
        api_client.force_authenticate(musician)
        assert api_client.post(f"{ALBUMS}{drafts.id}/").status_code == 201

    def test_unsave_is_idempotent(self, listener_client, listener, musician):
        lp = album(musician)
        listener_client.post(f"{ALBUMS}{lp.id}/")
        response = listener_client.delete(f"{ALBUMS}{lp.id}/")
        assert (response.status_code, response.json()) == (200, {"saved": False})
        assert not SavedAlbum.objects.filter(user=listener).exists()
        assert listener_client.delete(f"{ALBUMS}{lp.id}/").status_code == 200
        assert listener_client.delete(f"{ALBUMS}999999/").status_code == 200

    def test_unpublished_album_drops_out_and_comes_back(self, listener_client, musician):
        lp = album(musician)
        listener_client.post(f"{ALBUMS}{lp.id}/")
        Song.objects.filter(album=lp).update(is_published=False)
        assert results(listener_client.get(ALBUMS)) == []
        Song.objects.filter(album=lp).update(is_published=True)
        assert names(results(listener_client.get(ALBUMS))) == ["LP"]

    def test_hidden_album_can_still_be_unsaved(self, listener_client, listener, musician):
        lp = album(musician)
        listener_client.post(f"{ALBUMS}{lp.id}/")
        Song.objects.filter(album=lp).update(is_published=False)
        assert listener_client.delete(f"{ALBUMS}{lp.id}/").status_code == 200
        assert not SavedAlbum.objects.filter(user=listener).exists()

    def test_saved_status(self, listener_client, musician):
        lp = album(musician)
        url = f"{ALBUMS}{lp.id}/"
        assert listener_client.get(url).json() == {"saved": False, "can_save": True}
        listener_client.post(url)
        assert listener_client.get(url).json() == {"saved": True, "can_save": True}
        Song.objects.filter(album=lp).update(is_published=False)  # hidden: reads as unsaved
        assert listener_client.get(url).json() == {"saved": False, "can_save": False}
        unknown = listener_client.get(f"{ALBUMS}999999/").json()
        assert unknown == {"saved": False, "can_save": False}

    def test_each_user_sees_only_their_own(self, api_client, listener, musician, other_musician):
        lp = album(musician)
        SavedAlbum.objects.create(user=other_musician, album=lp)
        api_client.force_authenticate(listener)
        assert results(api_client.get(ALBUMS)) == []

    def test_deleting_the_album_removes_the_save(self, listener_client, listener, musician):
        lp = album(musician)
        listener_client.post(f"{ALBUMS}{lp.id}/")
        lp.delete()
        assert not SavedAlbum.objects.filter(user=listener).exists()


# --------------------------------------------------------------------------
# Saved playlists (other people's)
# --------------------------------------------------------------------------
class TestSavedPlaylists:
    def test_save_someone_elses_public_playlist(self, listener_client, listener, musician):
        mix = playlist(musician, "Road Trip", songs=[song(musician), song(musician)])
        first = listener_client.post(f"{PLAYLISTS}{mix.id}/")
        again = listener_client.post(f"{PLAYLISTS}{mix.id}/")
        assert (first.status_code, first.json()) == (201, {"saved": True})
        assert again.status_code == 200
        assert SavedPlaylist.objects.filter(user=listener, playlist=mix).count() == 1

    def test_saved_playlist_is_listed_with_owner_and_count(self, listener_client, musician):
        mix = playlist(musician, "Road Trip", songs=[song(musician), song(musician)])
        listener_client.post(f"{PLAYLISTS}{mix.id}/")
        row = results(listener_client.get(PLAYLISTS))[0]
        assert row["id"] == mix.id
        assert row["name"] == "Road Trip"
        assert row["owner"] == {"id": musician.id, "username": musician.username}
        assert row["item_count"] == 2
        assert row["saved_at"]

    def test_saved_status(self, listener_client, musician):
        mix = playlist(musician)
        url = f"{PLAYLISTS}{mix.id}/"
        assert listener_client.get(url).json() == {"saved": False, "can_save": True}
        listener_client.post(url)
        assert listener_client.get(url).json() == {"saved": True, "can_save": True}
        Playlist.objects.filter(pk=mix.pk).update(is_public=False)
        assert listener_client.get(url).json() == {"saved": False, "can_save": False}

    def test_own_playlist_cannot_be_saved_says_status(self, listener_client, listener):
        for public in (True, False):
            mine = playlist(listener, public=public)
            response = listener_client.get(f"{PLAYLISTS}{mine.id}/")
            assert response.status_code == 200
            assert response.json() == {"saved": False, "can_save": False}

    def test_public_playlist_not_on_profile_can_be_saved(self, listener_client, musician):
        mix = playlist(musician)  # public, but not shown on the owner's profile
        assert not mix.is_displayed
        assert listener_client.post(f"{PLAYLISTS}{mix.id}/").status_code == 201
        assert names(results(listener_client.get(PLAYLISTS)), "name") == ["Mix"]

    def test_hidden_playlist_cannot_be_saved(self, listener_client, musician):
        hidden = playlist(musician, public=False)
        assert listener_client.post(f"{PLAYLISTS}{hidden.id}/").status_code == 404
        assert listener_client.post(f"{PLAYLISTS}999999/").status_code == 404

    def test_own_playlist_cannot_be_saved(self, listener_client, listener):
        mine = playlist(listener, public=False)
        response = listener_client.post(f"{PLAYLISTS}{mine.id}/")
        assert response.status_code == 400
        assert "own playlist" in response.json()["error"]["fields"]["playlist"][0]
        assert not SavedPlaylist.objects.exists()

    def test_playlist_hidden_later_drops_out_and_comes_back(self, listener_client, musician):
        mix = playlist(musician)
        listener_client.post(f"{PLAYLISTS}{mix.id}/")
        Playlist.objects.filter(pk=mix.pk).update(is_public=False)
        assert results(listener_client.get(PLAYLISTS)) == []
        assert listener_client.delete(f"{PLAYLISTS}{mix.id}/").status_code == 200
        assert not SavedPlaylist.objects.exists()

    def test_hidden_then_shown_again_returns(self, listener_client, musician):
        mix = playlist(musician)
        listener_client.post(f"{PLAYLISTS}{mix.id}/")
        Playlist.objects.filter(pk=mix.pk).update(is_public=False)
        Playlist.objects.filter(pk=mix.pk).update(is_public=True)
        assert names(results(listener_client.get(PLAYLISTS)), "name") == ["Mix"]

    def test_deactivated_owners_playlists_drop_out(self, listener_client, musician):
        mix = playlist(musician)
        listener_client.post(f"{PLAYLISTS}{mix.id}/")
        User.objects.filter(pk=musician.pk).update(is_active=False)
        assert results(listener_client.get(PLAYLISTS)) == []
        assert listener_client.post(f"{PLAYLISTS}{mix.id}/").status_code == 404

    def test_deleting_the_playlist_removes_the_save(self, listener_client, listener, musician):
        mix = playlist(musician)
        listener_client.post(f"{PLAYLISTS}{mix.id}/")
        mix.delete()
        assert not SavedPlaylist.objects.filter(user=listener).exists()


# --------------------------------------------------------------------------
# Saved "All about <artist>" playlists
# --------------------------------------------------------------------------
class TestSavedArtistPlaylists:
    def test_save_list_and_unsave(self, listener_client, listener, musician):
        song(musician, "One")
        song(musician, "Two")
        song(musician, "Draft", is_published=False)
        url = f"{ARTIST_PLAYLISTS}{musician.id}/"
        assert listener_client.get(url).json() == {"saved": False, "can_save": True}

        assert listener_client.post(url).status_code == 201
        assert listener_client.post(url).status_code == 200
        assert listener_client.get(url).json() == {"saved": True, "can_save": True}
        [row] = results(listener_client.get(ARTIST_PLAYLISTS))
        assert (row["id"], row["artist"]["username"]) == (musician.id, musician.username)
        assert row["song_count"] == 2  # drafts are not counted
        assert row["saved_at"]
        assert not Playlist.objects.exists()  # no playlist is made for it

        for _ in range(2):
            assert listener_client.delete(url).json() == {"saved": False}
        assert not SavedArtistPlaylist.objects.filter(user=listener).exists()

    def test_only_active_musicians_with_a_published_song(
        self, listener_client, listener, musician, other_musician
    ):
        song(musician, is_published=False)
        song(other_musician)
        other_musician.is_active = False
        other_musician.save()
        for pk in (musician.id, other_musician.id, listener.id, 999_999):
            url = f"{ARTIST_PLAYLISTS}{pk}/"
            assert listener_client.post(url).status_code == 404
            assert listener_client.get(url).json() == {"saved": False, "can_save": False}

    def test_drops_out_while_the_artist_has_nothing_published(self, listener_client, musician):
        track = song(musician)
        listener_client.post(f"{ARTIST_PLAYLISTS}{musician.id}/")
        Song.objects.filter(pk=track.pk).update(is_published=False)
        assert results(listener_client.get(ARTIST_PLAYLISTS)) == []
        Song.objects.filter(pk=track.pk).update(is_published=True)
        assert len(results(listener_client.get(ARTIST_PLAYLISTS))) == 1

    def test_each_user_sees_only_their_own(self, api_client, listener, musician, other_musician):
        song(musician)
        SavedArtistPlaylist.objects.create(user=listener, artist=musician)
        api_client.force_authenticate(other_musician)
        assert results(api_client.get(ARTIST_PLAYLISTS)) == []

    @pytest.mark.parametrize("ordering", ["recent", "title", "artist"])
    def test_orderings(self, listener_client, listener, musician, other_musician, ordering):
        for artist in (other_musician, musician):
            song(artist)
            SavedArtistPlaylist.objects.create(user=listener, artist=artist)
        rows = results(listener_client.get(ARTIST_PLAYLISTS, {"ordering": ordering}))
        assert [row["id"] for row in rows] == [musician.id, other_musician.id]


# --------------------------------------------------------------------------
# Overview
# --------------------------------------------------------------------------
class TestOverview:
    @pytest.fixture
    def library(self, listener, musician, other_musician):
        liked_first, liked_second = song(musician, "Liked first"), song(musician, "Liked second")
        SongLike.objects.create(user=listener, song=liked_first)
        SongLike.objects.create(user=listener, song=liked_second)
        SongLike.objects.create(user=listener, song=song(musician, "Now a draft"))
        Song.objects.filter(title="Now a draft").update(is_published=False)

        SavedAlbum.objects.create(user=listener, album=album(musician, "Saved LP"))
        Follow.objects.create(follower=listener, followee=musician)
        Follow.objects.create(
            follower=listener,
            followee=User.objects.create_user("friend", "friend@example.com", "pw-123456!"),
        )
        playlist(listener, "My hidden mix", public=False)
        SavedPlaylist.objects.create(user=listener, playlist=playlist(other_musician, "Theirs"))
        SavedArtistPlaylist.objects.create(user=listener, artist=musician)

    def test_lists_every_section(self, listener_client, library, musician):
        body = listener_client.get(LIBRARY).json()
        assert set(body) == {
            "liked_songs", "saved_albums", "followed_artists", "playlists", "saved_playlists",
            "saved_artist_playlists",
        }
        # Liked songs: newest like first, unpublished ones left out.
        assert body["liked_songs"]["count"] == 2
        assert names(body["liked_songs"]["results"]) == ["Liked second", "Liked first"]
        assert body["liked_songs"]["results"][0]["is_liked"] is True
        assert names(body["saved_albums"]["results"]) == ["Saved LP"]
        # Followed artists: musicians only, not listeners the user follows.
        artists = body["followed_artists"]
        assert (artists["count"], artists["results"][0]["id"]) == (1, musician.id)
        assert artists["results"][0]["is_following"] is True
        # Own playlists include hidden ones; saved ones are someone else's.
        assert names(body["playlists"]["results"], "name") == ["My hidden mix"]
        assert names(body["saved_playlists"]["results"], "name") == ["Theirs"]
        about = body["saved_artist_playlists"]
        assert (about["count"], about["results"][0]["id"]) == (1, musician.id)

    def test_limit_caps_results_but_not_count(self, listener_client, library):
        body = listener_client.get(LIBRARY, {"limit": 1}).json()
        assert body["liked_songs"]["count"] == 2
        assert len(body["liked_songs"]["results"]) == 1

    @pytest.mark.parametrize("limit", [0, 51, "abc"])
    def test_invalid_limit_is_rejected(self, listener_client, limit):
        assert listener_client.get(LIBRARY, {"limit": limit}).status_code == 400

    def test_empty_library(self, listener_client):
        body = listener_client.get(LIBRARY).json()
        assert all(section == {"count": 0, "results": []} for section in body.values())

    def test_query_count_is_fixed(
        self, listener_client, listener, musician, django_assert_max_num_queries
    ):
        for i in range(5):
            track = song(musician, f"S{i}")
            SongLike.objects.create(user=listener, song=track)
            SavedAlbum.objects.create(user=listener, album=album(musician, f"A{i}"))
            SavedPlaylist.objects.create(user=listener, playlist=playlist(musician, f"P{i}"))
            playlist(listener, f"Mine {i}")
        Follow.objects.create(follower=listener, followee=musician)
        # count + rows per section, plus one query for the liked songs' genres
        with django_assert_max_num_queries(13):
            listener_client.get(LIBRARY)


# --------------------------------------------------------------------------
# Section lists: liked songs, and ?ordering= on every list
# --------------------------------------------------------------------------
def save_in_order(model, user, field, items):
    """Saves (or likes) the items one by one, so the last one is the newest."""
    for item in items:
        model.objects.create(user=user, **{field: item})


class TestLikedSongs:
    def test_newest_like_first_published_only(self, listener_client, listener, musician):
        first, second = song(musician, "First"), song(musician, "Second")
        draft = song(musician, "Draft", is_published=False)
        save_in_order(SongLike, listener, "song", [first, second, draft])

        rows = results(listener_client.get(SONGS))

        assert names(rows) == ["Second", "First"]
        assert all(row["is_liked"] for row in rows)

    def test_unliked_and_unpublished_songs_disappear(self, listener_client, listener, musician):
        kept, unliked, hidden = song(musician, "Kept"), song(musician, "Unliked"), song(
            musician, "Hidden"
        )
        save_in_order(SongLike, listener, "song", [kept, unliked, hidden])
        SongLike.objects.filter(song=unliked).delete()
        Song.objects.filter(pk=hidden.pk).update(is_published=False)

        assert names(results(listener_client.get(SONGS))) == ["Kept"]

    def test_each_user_sees_only_their_own(self, api_client, listener, musician, other_musician):
        SongLike.objects.create(user=other_musician, song=song(musician, "Not mine"))
        api_client.force_authenticate(listener)
        assert results(api_client.get(SONGS)) == []


class TestOrdering:
    @pytest.fixture
    def collection(self, listener, musician, other_musician):
        """Saved in the order b, C, a: by artist2, artist1, artist2."""
        songs = [
            song(other_musician, "b song"),
            song(musician, "C song"),
            song(other_musician, "a song"),
        ]
        save_in_order(SongLike, listener, "song", songs)
        albums = [
            album(other_musician, "b LP"),
            album(musician, "C LP"),
            album(other_musician, "a LP"),
        ]
        save_in_order(SavedAlbum, listener, "album", albums)
        lists = [
            playlist(other_musician, "b mix"),
            playlist(musician, "C mix"),
            playlist(other_musician, "a mix"),
        ]
        save_in_order(SavedPlaylist, listener, "playlist", lists)

    @pytest.mark.parametrize(
        "url, key, word",
        [(SONGS, "title", "song"), (ALBUMS, "title", "LP"), (PLAYLISTS, "name", "mix")],
    )
    @pytest.mark.parametrize(
        "ordering, expected",
        [
            (None, ["a", "C", "b"]),  # default: newest save first
            ("recent", ["a", "C", "b"]),
            ("title", ["a", "b", "C"]),  # A to Z, ignoring case
            ("artist", ["C", "a", "b"]),  # artist1 first, then artist2's by title
        ],
    )
    def test_orderings(self, listener_client, collection, url, key, word, ordering, expected):
        params = {"ordering": ordering} if ordering else {}
        rows = results(listener_client.get(url, params))
        assert names(rows, key) == [f"{letter} {word}" for letter in expected]

    @pytest.mark.parametrize("url", [SONGS, ALBUMS, PLAYLISTS])
    def test_unknown_ordering_is_rejected(self, listener_client, url):
        response = listener_client.get(url, {"ordering": "plays"})
        assert response.status_code == 400
        assert "ordering" in response.json()["error"]["fields"]


@pytest.mark.parametrize("url", [SONGS, ALBUMS, PLAYLISTS])
@pytest.mark.parametrize("ordering", ["recent", "title", "artist"])
def test_list_query_count_does_not_grow(
    listener_client, listener, musician, url, ordering, django_assert_max_num_queries
):
    for i in range(6):
        SongLike.objects.create(user=listener, song=song(musician, f"S{i}"))
        SavedAlbum.objects.create(user=listener, album=album(musician, f"A{i}"))
        SavedPlaylist.objects.create(user=listener, playlist=playlist(musician, f"P{i}"))
    # Auth aside: one count and one page query, however many items there are.
    with django_assert_max_num_queries(3):
        assert len(results(listener_client.get(url, {"ordering": ordering}))) == 6


@pytest.mark.parametrize(
    "method, url",
    [
        ("get", LIBRARY),
        ("get", SONGS),
        ("get", ALBUMS),
        ("get", f"{ALBUMS}1/"),
        ("post", f"{ALBUMS}1/"),
        ("delete", f"{ALBUMS}1/"),
        ("get", PLAYLISTS),
        ("get", f"{PLAYLISTS}1/"),
        ("post", f"{PLAYLISTS}1/"),
        ("delete", f"{PLAYLISTS}1/"),
        ("get", ARTIST_PLAYLISTS),
        ("post", f"{ARTIST_PLAYLISTS}1/"),
    ],
)
def test_login_is_required(api_client, method, url):
    assert getattr(api_client, method)(url).status_code == 401
