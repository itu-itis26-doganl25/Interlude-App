"""WBS-7.3: browse feed — live public rooms, trending this week and new releases."""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.analytics.models import ListeningEvent
from apps.catalogue.models import Album, Song
from apps.rooms.models import Room, RoomParticipant

pytestmark = pytest.mark.django_db

BROWSE = reverse("analytics:browse")
COMPLETE = ListeningEvent.EventType.COMPLETE


def make_room(host, name="Room", **fields) -> Room:
    room = Room.objects.create(name=name, host=host, **fields)
    RoomParticipant.objects.create(room=room, user=host)
    return room


def make_album(artist, title="Album") -> Album:
    return Album.objects.create(title=title, artist=artist)


def put_on_album(song, album) -> None:
    Song.objects.filter(pk=song.pk).update(album=album)


def created(obj, minutes_ago: int) -> None:
    """Spread creation times so newest-first order is deterministic."""
    type(obj).objects.filter(pk=obj.pk).update(
        created_at=timezone.now() - timedelta(minutes=minutes_ago)
    )


def test_anonymous_gets_401(api_client):
    response = api_client.get(BROWSE)

    assert response.status_code == 401
    assert response.data["error"]["code"] == "not_authenticated"


def test_empty_platform_returns_empty_lists(api_client, listener):
    api_client.force_authenticate(listener)

    response = api_client.get(BROWSE)

    assert response.status_code == 200
    assert response.json() == {"rooms": [], "trending": [], "new_songs": [], "new_singles": [], "new_albums": []}


def test_feed_combines_rooms_trending_and_new_releases(
    api_client, listener, musician, make_song, make_event
):
    room = make_room(musician, "Friday Night")
    RoomParticipant.objects.create(room=room, user=listener)
    album = make_album(musician, "Night Shift EP")
    song = make_song(musician, "Night Shift")
    put_on_album(song, album)
    make_event(song, listener, COMPLETE)
    api_client.force_authenticate(listener)

    data = api_client.get(BROWSE).json()

    assert [r["name"] for r in data["rooms"]] == ["Friday Night"]
    assert data["rooms"][0]["participant_count"] == 2
    assert data["rooms"][0]["host"] == {"id": musician.id, "username": musician.username}
    assert [s["title"] for s in data["trending"]] == ["Night Shift"]
    assert [s["title"] for s in data["new_songs"]] == ["Night Shift"]
    assert data["new_songs"][0]["album_title"] == "Night Shift EP"
    assert data["new_singles"] == []
    assert [a["title"] for a in data["new_albums"]] == ["Night Shift EP"]
    assert data["new_albums"][0]["song_count"] == 1


def test_only_open_public_rooms_newest_first(api_client, listener, musician, other_musician):
    old = make_room(musician, "Old")
    new = make_room(other_musician, "New")
    make_room(musician, "Private", is_private=True)
    make_room(musician, "Closed", is_active=False, closed_at=timezone.now())
    created(old, 10)
    created(new, 1)
    api_client.force_authenticate(listener)

    data = api_client.get(BROWSE).json()

    assert [r["name"] for r in data["rooms"]] == ["New", "Old"]


def test_invite_token_is_hidden_from_non_hosts(api_client, listener, musician):
    make_room(musician, "Public", invite_token="host-only-invite")
    api_client.force_authenticate(listener)

    data = api_client.get(BROWSE).json()

    assert data["rooms"][0]["invite_token"] is None


def test_new_releases_leave_out_drafts_and_empty_albums(
    api_client, listener, musician, make_song
):
    draft_album = make_album(musician, "Draft Album")
    put_on_album(make_song(musician, "Draft", published=False), draft_album)
    make_album(musician, "Empty Album")
    make_song(musician, "Out Now")
    api_client.force_authenticate(listener)

    data = api_client.get(BROWSE).json()

    assert [s["title"] for s in data["new_songs"]] == ["Out Now"]
    assert [s["title"] for s in data["new_singles"]] == ["Out Now"]
    assert "created_at" in data["new_singles"][0]
    assert data["new_albums"] == []


def test_new_releases_newest_first(api_client, listener, musician, make_song):
    older, newer = make_song(musician, "Older"), make_song(musician, "Newer")
    created(older, 10)
    created(newer, 1)
    first, second = make_album(musician, "First"), make_album(musician, "Second")
    put_on_album(older, first)
    put_on_album(newer, second)
    created(first, 10)
    created(second, 1)
    api_client.force_authenticate(listener)

    data = api_client.get(BROWSE).json()

    assert [s["title"] for s in data["new_songs"]] == ["Newer", "Older"]
    assert [a["title"] for a in data["new_albums"]] == ["Second", "First"]


def test_each_list_is_limited_to_10(api_client, listener, musician, make_song, make_event):
    for i in range(12):
        make_room(musician, f"Room {i}")
        song = make_song(musician, f"S{i}")
        put_on_album(song, make_album(musician, f"A{i}"))
        make_event(song, listener, COMPLETE)
        make_song(musician, f"Single {i}")
    api_client.force_authenticate(listener)

    data = api_client.get(BROWSE).json()

    assert {key: len(items) for key, items in data.items()} == {
        "rooms": 10,
        "trending": 10,
        "new_songs": 10,
        "new_singles": 10,
        "new_albums": 10,
    }


def test_query_count_does_not_grow_with_the_feed(
    api_client, listener, musician, make_song, make_event, django_assert_max_num_queries
):
    for i in range(10):
        make_room(musician, f"Room {i}")
        song = make_song(musician, f"S{i}")
        put_on_album(song, make_album(musician, f"A{i}"))
        make_event(song, listener, COMPLETE)
        make_song(musician, f"Single {i}")
    api_client.force_authenticate(listener)

    # One query per list (NFR-06), plus genre prefetches for nonempty song lists;
    # no N+1 over rooms, songs, singles or albums.
    with django_assert_max_num_queries(8):
        response = api_client.get(BROWSE)

    assert response.status_code == 200


def test_feed_reveals_no_listeners_or_audio(
    api_client, listener, musician, make_song, make_event
):
    make_room(musician, "Room")
    song = make_song(musician, "Song")
    make_event(song, listener, COMPLETE)
    api_client.force_authenticate(listener)

    data = api_client.get(BROWSE).json()

    for card in data["trending"] + data["new_songs"] + data["new_singles"]:
        assert "audio_file" not in card
        assert set(card["artist"]) == {"id", "username"}
    assert "participants" not in data["rooms"][0]
    assert listener.username not in str(data)


def test_single_releases_are_independent_of_the_new_song_limit(
    api_client, listener, musician, make_song
):
    older = make_song(musician, "Older single")
    newer = make_song(musician, "Newer single")
    created(older, 40)
    created(newer, 30)
    make_song(musician, "Unpublished single", published=False)
    album = make_album(musician, "Album")
    for i in range(12):
        put_on_album(make_song(musician, f"Album track {i}"), album)
    api_client.force_authenticate(listener)

    data = api_client.get(BROWSE).json()

    assert all(s["album"] is not None for s in data["new_songs"])
    assert [s["title"] for s in data["new_singles"]] == ["Newer single", "Older single"]
    assert all(s["album"] is None and s["created_at"] for s in data["new_singles"])
