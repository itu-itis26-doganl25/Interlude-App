"""WBS-7.6: up-next recommendations — same artist and genre first, then trending."""

from datetime import timedelta

import pytest
from django.urls import reverse
from django.utils import timezone

from apps.analytics.models import ListeningEvent
from apps.catalogue.models import Genre

pytestmark = pytest.mark.django_db

UP_NEXT = reverse("analytics:up-next")
COMPLETE = ListeningEvent.EventType.COMPLETE


@pytest.fixture
def song(make_song):
    def _make(artist, title, genres=(), published=True):
        created = make_song(artist, title, published=published)
        created.genres.set([Genre.objects.get(name__iexact=name) for name in genres])
        return created

    return _make


def plays(make_event, track, listener, count: int, days_ago: int = 1) -> None:
    for _ in range(count):
        make_event(track, listener, COMPLETE, on=timezone.localdate() - timedelta(days=days_ago))


def titles(response) -> list[str]:
    return [item["title"] for item in response.json()]


def get(client, **params):
    return client.get(UP_NEXT, params)


def test_ranks_same_artist_and_genre_then_artist_then_genre_then_trending(
    api_client, listener, musician, other_musician, song, make_event
):
    seed = song(musician, "Seed", ["indie"])
    song(musician, "Artist+Genre", ["Indie"])
    song(musician, "Artist only", ["jazz"])
    song(other_musician, "Genre only", ["indie"])
    trending = song(other_musician, "Trending", ["rock"])
    song(other_musician, "Unrelated, never played", ["rock"])
    plays(make_event, trending, listener, 1)
    api_client.force_authenticate(listener)

    response = get(api_client, seed=seed.id)

    assert response.status_code == 200
    assert titles(response) == ["Artist+Genre", "Artist only", "Genre only", "Trending"]


def test_more_weekly_plays_first_inside_a_tier(
    api_client, listener, musician, song, make_event
):
    seed = song(musician, "Seed")
    quiet, busy, old_hit = song(musician, "Quiet"), song(musician, "Busy"), song(musician, "Old hit")
    plays(make_event, busy, listener, 3)
    plays(make_event, quiet, listener, 1)
    plays(make_event, old_hit, listener, 5, days_ago=10)  # outside the 7-day window
    api_client.force_authenticate(listener)

    assert titles(get(api_client, seed=seed.id)) == ["Busy", "Quiet", "Old hit"]


def test_seed_queued_and_unpublished_songs_are_never_recommended(api_client, musician, song):
    seed = song(musician, "Seed")
    queued = song(musician, "Queued")
    song(musician, "Draft", published=False)
    song(musician, "Fresh")
    api_client.force_authenticate(musician)  # even the musician gets no own drafts

    response = get(api_client, seed=seed.id, exclude=f"{queued.id}, 999999")

    assert titles(response) == ["Fresh"]


def test_sharing_any_one_genre_counts_as_same_genre(
    api_client, listener, musician, other_musician, song
):
    seed = song(musician, "Seed", ["indie", "folk"])
    song(other_musician, "Shares folk", ["folk", "country"])
    song(other_musician, "Shares both", ["indie", "folk"])  # still listed once
    song(other_musician, "Shares none", ["metal"])
    api_client.force_authenticate(listener)

    assert titles(get(api_client, seed=seed.id)) == ["Shares folk", "Shares both"]


def test_blank_genre_does_not_match_other_blank_genres(
    api_client, listener, musician, other_musician, song
):
    seed = song(musician, "Seed", [])
    song(other_musician, "Also blank", [])
    api_client.force_authenticate(listener)

    assert titles(get(api_client, seed=seed.id)) == []


def test_up_to_10_by_default_and_limit_param(api_client, listener, musician, song):
    seed = song(musician, "Seed")
    for i in range(12):
        song(musician, f"S{i}")
    api_client.force_authenticate(listener)

    assert len(get(api_client, seed=seed.id).json()) == 10
    assert len(get(api_client, seed=seed.id, limit=3).json()) == 3


@pytest.mark.parametrize(
    "params, field",
    [
        ({"seed": None}, "seed"),  # missing
        ({"seed": "abc"}, "seed"),
        ({"limit": 11}, "limit"),
        ({"limit": 0}, "limit"),
        ({"exclude": "1,two"}, "exclude"),
        ({"exclude": ",".join(str(i) for i in range(1, 102))}, "exclude"),  # 101 ids
        # Regression: non-ASCII digits made int() raise (500); huge ids overflow the DB.
        ({"exclude": "\u00b2"}, "exclude"),
        ({"exclude": "0"}, "exclude"),
        ({"exclude": str(2**63)}, "exclude"),
        ({"seed": str(2**63)}, "seed"),
    ],
)
def test_bad_params_are_400(api_client, listener, musician, song, params, field):
    seed = song(musician, "Seed")
    api_client.force_authenticate(listener)

    query = {key: value for key, value in {"seed": seed.id, **params}.items() if value is not None}
    response = get(api_client, **query)

    assert response.status_code == 400
    assert response.data["error"]["code"] == "validation_error"
    assert response.data["error"]["message"].startswith(f"{field}:")


def test_100_excluded_ids_are_accepted(api_client, listener, musician, song):
    seed = song(musician, "Seed")
    api_client.force_authenticate(listener)

    response = get(api_client, seed=seed.id, exclude=",".join(str(i) for i in range(1, 101)))

    assert response.status_code == 200


def test_seed_the_user_cannot_play_is_404(api_client, listener, musician, song):
    draft = song(musician, "Draft", published=False)
    api_client.force_authenticate(listener)

    for seed_id in (draft.id, 999999):
        response = get(api_client, seed=seed_id)
        assert response.status_code == 404
        assert response.data["error"]["code"] == "not_found"


def test_anonymous_gets_401(api_client, musician, song):
    response = get(api_client, seed=song(musician, "Seed").id)

    assert response.status_code == 401
    assert response.data["error"]["code"] == "not_authenticated"


def test_cards_hold_no_audio_or_listener(api_client, listener, musician, song, make_event):
    seed = song(musician, "Seed")
    plays(make_event, song(musician, "Next"), listener, 1)
    api_client.force_authenticate(listener)

    data = get(api_client, seed=seed.id).json()

    assert "audio_file" not in data[0]
    assert set(data[0]["artist"]) == {"id", "username"}
    assert listener.username not in str(data)


def test_two_queries_whatever_the_catalogue_size(
    api_client, listener, musician, song, make_event, django_assert_max_num_queries
):
    seed = song(musician, "Seed")
    for i in range(10):
        plays(make_event, song(musician, f"S{i}"), listener, 1)
    api_client.force_authenticate(listener)

    # the seed, the ranked list (NFR-06), then the listed songs' genres
    with django_assert_max_num_queries(3):
        assert get(api_client, seed=seed.id).status_code == 200
