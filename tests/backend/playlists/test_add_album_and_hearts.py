"""
Adding a whole album to a playlist (POST /api/playlists/{id}/albums/), and the
`is_liked` flag on playlist songs and search results (the heart on each row).
"""

import pytest
from django.urls import reverse

from apps.catalogue.models import Album, SongLike
from apps.playlists.models import Playlist, PlaylistItem

pytestmark = pytest.mark.django_db


def add_album_url(playlist_id: int) -> str:
    return reverse("playlists:playlist-add-album", args=[playlist_id])


def detail(playlist_id: int) -> str:
    return reverse("playlists:playlist-detail", args=[playlist_id])


@pytest.fixture
def album(musician, make_song):
    album = Album.objects.create(title="Blue", artist=musician)
    for number, title in [(2, "Second"), (1, "First"), (3, "Third")]:
        song = make_song(title)
        song.album, song.track_number = album, number
        song.save()
    return album


def titles(playlist: Playlist) -> list[str]:
    return list(playlist.items.order_by("position").values_list("song__title", flat=True))


# --- Add an album --------------------------------------------------------------------


def test_adds_songs_in_track_order(client_for, owner, album):
    playlist = Playlist.objects.create(owner=owner, name="Mix")

    response = client_for(owner).post(add_album_url(playlist.id), {"album": album.id})

    assert response.status_code == 201
    assert response.data["skipped"] == 0
    assert [item["song"]["title"] for item in response.data["added"]] == [
        "First",
        "Second",
        "Third",
    ]
    assert titles(playlist) == ["First", "Second", "Third"]


def test_appends_after_existing_songs_and_skips_duplicates(
    client_for, owner, album, make_song
):
    playlist = Playlist.objects.create(owner=owner, name="Mix")
    other = make_song("Other")
    second = album.songs.get(title="Second")
    PlaylistItem.objects.create(playlist=playlist, song=other, position=0)
    PlaylistItem.objects.create(playlist=playlist, song=second, position=1)

    response = client_for(owner).post(add_album_url(playlist.id), {"album": album.id})

    assert response.status_code == 201
    assert response.data["skipped"] == 1
    assert titles(playlist) == ["Other", "Second", "First", "Third"]


def test_adding_twice_adds_nothing(client_for, owner, album):
    playlist = Playlist.objects.create(owner=owner, name="Mix")
    client = client_for(owner)
    client.post(add_album_url(playlist.id), {"album": album.id})

    response = client.post(add_album_url(playlist.id), {"album": album.id})

    assert response.status_code == 200
    assert response.data == {"added": [], "skipped": 3}
    assert playlist.items.count() == 3


def test_leaves_out_unpublished_songs(client_for, owner, album, make_song):
    draft = make_song("Draft", published=False)
    draft.album, draft.track_number = album, 4
    draft.save()
    playlist = Playlist.objects.create(owner=owner, name="Mix")

    client_for(owner).post(add_album_url(playlist.id), {"album": album.id})

    assert "Draft" not in titles(playlist)


def test_only_the_owner_can_add(client_for, owner, other_user, album):
    playlist = Playlist.objects.create(owner=owner, name="Mix", is_public=True)

    response = client_for(other_user).post(add_album_url(playlist.id), {"album": album.id})

    assert response.status_code == 404
    assert playlist.items.count() == 0


def test_album_with_no_visible_songs_is_rejected(client_for, owner, musician, make_song):
    hidden = Album.objects.create(title="Unreleased", artist=musician)
    song = make_song("Secret", published=False)
    song.album = hidden
    song.save()
    playlist = Playlist.objects.create(owner=owner, name="Mix")

    response = client_for(owner).post(add_album_url(playlist.id), {"album": hidden.id})

    assert response.status_code == 400
    assert "album" in response.json()["error"]["fields"]


def test_requires_login(api_client, owner, album):
    playlist = Playlist.objects.create(owner=owner, name="Mix")

    assert api_client.post(add_album_url(playlist.id), {"album": album.id}).status_code == 401


# --- Hearts --------------------------------------------------------------------------


def test_playlist_songs_say_whether_the_viewer_likes_them(
    client_for, owner, other_user, make_song
):
    liked, plain = make_song("Liked"), make_song("Plain")
    playlist = Playlist.objects.create(owner=owner, name="Mix", is_public=True)
    PlaylistItem.objects.create(playlist=playlist, song=liked, position=0)
    PlaylistItem.objects.create(playlist=playlist, song=plain, position=1)
    SongLike.objects.create(user=other_user, song=liked)

    items = client_for(other_user).get(detail(playlist.id)).data["items"]
    assert [item["song"]["is_liked"] for item in items] == [True, False]

    # Likes are per viewer: the owner has not liked either song.
    items = client_for(owner).get(detail(playlist.id)).data["items"]
    assert [item["song"]["is_liked"] for item in items] == [False, False]


def test_search_results_say_whether_the_viewer_likes_them(client_for, owner, make_song):
    liked = make_song("Sunny day")
    make_song("Sunny night")
    SongLike.objects.create(user=owner, song=liked)

    response = client_for(owner).get(reverse("search"), {"q": "sunny"})

    flags = {song["title"]: song["is_liked"] for song in response.data["songs"]["results"]}
    assert flags == {"Sunny day": True, "Sunny night": False}
