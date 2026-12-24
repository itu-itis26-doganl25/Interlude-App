"""Playlist songs and the player's queue carry a cover: the song's own, else its album's."""
import pytest

from apps.catalogue.models import Album
from apps.playlists.models import Playlist, PlaylistItem

pytestmark = pytest.mark.django_db


@pytest.fixture
def songs(musician, make_song):
    album = Album.objects.create(title="LP", artist=musician, cover="covers/1/album.jpg")
    own, from_album, none = make_song("Own"), make_song("From album"), make_song("None")
    own.album, own.cover = album, "covers/1/own.jpg"
    own.save()
    from_album.album = album
    from_album.save()
    return [own, from_album, none]


def check(covers):
    assert covers[0].startswith("http") and covers[0].endswith("covers/1/own.jpg")
    assert covers[1].startswith("http") and covers[1].endswith("covers/1/album.jpg")
    assert covers[2] is None


def test_playlist_songs_have_covers(client_for, owner, songs):
    playlist = Playlist.objects.create(name="Mix", owner=owner)
    for position, song in enumerate(songs):
        PlaylistItem.objects.create(playlist=playlist, song=song, position=position)

    response = client_for(owner).get(f"/api/playlists/{playlist.id}/")

    check([item["song"]["cover"] for item in response.data["items"]])


def test_restored_queue_has_covers(client_for, owner, songs):
    response = client_for(owner).post(
        "/api/stream-urls/", {"song_ids": [song.id for song in songs]}, format="json"
    )

    check([item["song"]["cover"] for item in response.data["results"]])
