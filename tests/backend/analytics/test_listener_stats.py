"""WBS-12.2 "Your stats": a listener's own plays, listening time and top lists."""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.analytics.models import ListeningEvent
from apps.catalogue.models import Album, Genre
from apps.rooms.models import Room

pytestmark = pytest.mark.django_db

MY_STATS = reverse("analytics:my-stats")
PLAY = ListeningEvent.EventType.PLAY
SKIP = ListeningEvent.EventType.SKIP
COMPLETE = ListeningEvent.EventType.COMPLETE


def days_ago(n: int):
    return timezone.localdate() - timedelta(days=n)


def genre(name: str) -> Genre:
    return Genre.objects.get_or_create(name=name)[0]


@pytest.fixture
def complete(make_event):
    """`times` finished listens, started and completed, of one song."""

    def _complete(song, user, times=1, on=None, **kwargs):
        for _ in range(times):
            make_event(song, user, PLAY, on=on, **kwargs)
            make_event(song, user, COMPLETE, on=on, position=1, **kwargs)

    return _complete


@pytest.fixture
def get_stats(api_client):
    def _get(user, range_name="7d"):
        api_client.force_authenticate(user)
        response = api_client.get(MY_STATS, {"range": range_name})
        assert response.status_code == 200
        return response.json()

    return _get


def test_figures_match_the_known_dataset(
    get_stats, musician, other_musician, listener, make_song, make_event, complete
):
    album = Album.objects.create(title="First EP", artist=musician)
    alpha = make_song(musician, "Alpha", duration=200)
    alpha.album = album
    alpha.save()
    alpha.genres.set([genre("Rock"), genre("Jazz")])
    beta = make_song(musician, "Beta", duration=100)
    beta.genres.set([genre("Jazz")])
    single = make_song(other_musician, "Single", duration=50)  # no album, no genre
    room = Room.objects.create(name="Room", host=listener)

    complete(alpha, listener, times=2)
    complete(beta, listener, room=room)
    make_event(beta, listener, SKIP, position=30)  # counts as a play
    make_event(single, listener, SKIP, position=29)  # listening time only
    complete(single, listener)

    data = get_stats(listener)

    assert data["range"] == {
        "name": "7d",
        "start": str(days_ago(6)),
        "end": str(days_ago(0)),
        "tz": timezone.get_current_timezone_name(),
    }
    assert data["plays"] == 5
    assert data["listening_seconds"] == 2 * 200 + 100 + 30 + 29 + 50
    assert [(row["song"]["title"], row["plays"]) for row in data["top_songs"]] == [
        ("Alpha", 2),
        ("Beta", 2),
        ("Single", 1),
    ]
    assert data["top_artists"] == [
        {
            "artist": {"id": musician.pk, "username": "artist1", "display_name": "artist1"},
            "plays": 4,
        },
        {
            "artist": {"id": other_musician.pk, "username": "artist2", "display_name": "artist2"},
            "plays": 1,
        },
    ]
    assert data["top_albums"] == [
        {
            "album": {
                "id": album.pk,
                "title": "First EP",
                "artist": {"id": musician.pk, "username": "artist1"},
                "cover": None,
            },
            "plays": 2,
        }
    ]
    assert data["top_genres"] == [{"name": "Jazz", "plays": 4}, {"name": "Rock", "plays": 2}]


def test_only_the_days_of_the_range_count(get_stats, musician, listener, make_song, complete):
    song = make_song(musician, duration=60)
    complete(song, listener, on=days_ago(0))
    complete(song, listener, on=days_ago(6))
    complete(song, listener, on=days_ago(7))
    complete(song, listener, on=days_ago(89))
    complete(song, listener, on=days_ago(90))

    assert get_stats(listener, "7d")["plays"] == 2
    assert get_stats(listener, "30d")["plays"] == 3
    assert get_stats(listener, "90d")["plays"] == 4


def test_lists_hold_the_top_five_with_ties_by_name(
    get_stats, musician, listener, make_song, complete
):
    for title in ("F", "E", "D", "C", "B", "A"):
        complete(make_song(musician, title), listener)
    complete(make_song(musician, "Z"), listener, times=2)

    titles = [row["song"]["title"] for row in get_stats(listener)["top_songs"]]

    assert titles == ["Z", "A", "B", "C", "D"]


def test_other_listeners_are_never_included(
    get_stats, musician, other_musician, listener, make_song, complete
):
    song = make_song(musician, "Shared", duration=60)
    complete(song, listener)
    complete(song, other_musician, times=3)
    complete(song, None)  # a deleted account

    data = get_stats(listener)

    assert data["plays"] == 1
    assert data["listening_seconds"] == 60
    assert data["top_songs"][0]["plays"] == 1


def test_songs_the_user_cannot_open_are_left_out(
    get_stats, musician, listener, make_song, complete
):
    draft = make_song(musician, "Draft", published=False, duration=60)
    draft.genres.set([genre("Rock")])
    complete(draft, listener)
    complete(draft, musician)

    hidden = get_stats(listener)
    assert hidden["plays"] == 0
    assert hidden["listening_seconds"] == 0
    assert hidden["top_songs"] == hidden["top_artists"] == hidden["top_genres"] == []
    assert get_stats(musician)["plays"] == 1  # the musician still sees the own draft


def test_a_new_user_gets_empty_figures(get_stats, listener):
    data = get_stats(listener)

    assert data.pop("range")["name"] == "7d"
    assert data == {
        "plays": 0,
        "listening_seconds": 0,
        "top_songs": [],
        "top_artists": [],
        "top_albums": [],
        "top_genres": [],
    }


def test_top_asks_for_more_songs_and_leaves_the_other_lists_at_five(
    api_client, musician, listener, make_song, complete
):
    for index in range(8):
        complete(make_song(musician, f"Song {index}"), listener)
    api_client.force_authenticate(listener)

    data = api_client.get(MY_STATS, {"range": "7d", "top": 7}).json()

    assert len(data["top_songs"]) == 7
    assert len(data["top_artists"]) == 1


@pytest.mark.parametrize("top", ["0", "51", "many"])
def test_top_out_of_range_is_rejected(api_client, listener, top):
    api_client.force_authenticate(listener)

    assert api_client.get(MY_STATS, {"top": top}).status_code == 400


def test_default_range_is_30_days(api_client, listener):
    api_client.force_authenticate(listener)

    assert api_client.get(MY_STATS).json()["range"]["name"] == "30d"


def test_unknown_range_is_rejected(api_client, listener):
    api_client.force_authenticate(listener)

    response = api_client.get(MY_STATS, {"range": "1y"})

    assert response.status_code == 400
    assert response.data["error"]["code"] == "validation_error"


def test_anonymous_gets_401(api_client):
    response = api_client.get(MY_STATS)

    assert response.status_code == 401
    assert response.data["error"]["code"] == "not_authenticated"


def test_response_reveals_neither_the_user_nor_the_audio_file(
    get_stats, musician, listener, make_song, complete
):
    complete(make_song(musician), listener)

    body = str(get_stats(listener))

    assert listener.username not in body
    assert "audio_file" not in body


def test_query_count_does_not_grow_with_the_data(
    api_client, musician, listener, make_song, complete, django_assert_max_num_queries
):
    for i in range(6):
        song = make_song(musician, f"S{i}")
        song.album = Album.objects.create(title=f"A{i}", artist=musician)
        song.save()
        song.genres.set([genre("Rock"), genre("Jazz")])
        complete(song, listener)
    api_client.force_authenticate(listener)

    # Totals, four rankings, then the songs, their genres and the albums.
    with django_assert_max_num_queries(8):
        assert api_client.get(MY_STATS).status_code == 200


def test_top_artists_show_the_display_name(
    get_stats, complete, listener, musician, make_song
):
    musician.display_name = "The Blue Band"
    musician.save()
    complete(make_song(musician), listener)

    artist = get_stats(listener)["top_artists"][0]["artist"]

    assert artist == {
        "id": musician.pk,
        "username": musician.username,
        "display_name": "The Blue Band",
    }


def test_top_artists_fall_back_to_the_username(
    get_stats, complete, listener, musician, make_song
):
    # Rows written with update() skip User.save(), so display_name can be blank.
    type(musician).objects.filter(pk=musician.pk).update(display_name="")
    complete(make_song(musician), listener)

    artist = get_stats(listener)["top_artists"][0]["artist"]

    assert artist["display_name"] == musician.username
