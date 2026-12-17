"""
Combined search tests (WBS-7.1): songs, albums, artists, live rooms and users
in one request, or one section paginated with ?type= (also WBS-4.7 user search).
"""
import time

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.accounts.models import User
from apps.catalogue.models import Album, Genre, Song
from apps.rooms.models import Room, RoomParticipant

pytestmark = pytest.mark.django_db

SEARCH = "/api/search/"


def song(artist, title, genres=(), **kwargs):
    kwargs.setdefault("is_published", True)
    kwargs.setdefault("rights_confirmed", kwargs["is_published"])
    audio = SimpleUploadedFile("t.mp3", b"\x00", content_type="audio/mpeg")
    created = Song.objects.create(artist=artist, title=title, audio_file=audio, **kwargs)
    created.genres.set([Genre.objects.get(name__iexact=name) for name in genres])
    return created


def search(api_client, q, **params):
    response = api_client.get(SEARCH, {"q": q, **params})
    assert response.status_code == 200, response.content
    return response.json()


def room(host, name, **kwargs):
    created = Room.objects.create(name=name, host=host, **kwargs)
    RoomParticipant.objects.create(room=created, user=host)
    return created


def names(section, key="title"):
    return [item[key] for item in section["results"]]


@pytest.fixture
def catalogue(musician, other_musician):
    album = Album.objects.create(title="Blue Nights", artist=musician)
    return {
        "album": album,
        "other_album": Album.objects.create(title="Morning", artist=other_musician),
        "blue": song(musician, "Blue Hour", genres=["jazz"], album=album, track_number=1),
        "deep": song(musician, "Deep Blue", genres=["rock"], album=album, track_number=2),
        "sun": song(other_musician, "Sunrise", genres=["pop"]),
        "draft": song(musician, "Blue Draft", is_published=False),
    }


class TestSections:
    def test_returns_all_three_sections(self, api_client, catalogue, musician):
        body = search(api_client, "blue")
        assert body["query"] == "blue"
        assert set(names(body["songs"])) == {"Blue Hour", "Deep Blue"}
        assert names(body["albums"]) == ["Blue Nights"]
        assert body["artists"] == {"count": 0, "results": []}
        assert body["rooms"] == {"count": 0, "results": []}
        assert body["users"] == {"count": 0, "results": []}

    def test_finds_artists_by_name(self, api_client, catalogue, musician):
        body = search(api_client, "artist1")
        assert names(body["artists"], "username") == ["artist1"]
        assert body["artists"]["results"][0] == {
            "id": musician.id,
            "username": "artist1",
            "display_name": "artist1",
            "avatar_url": None,
            "role": "musician",
            "is_following": False,  # nobody is logged in
            "song_count": 2,  # published songs only
        }
        # The artist's songs and albums match too, through the artist name
        assert body["songs"]["count"] == 2
        assert names(body["albums"]) == ["Blue Nights"]

    def test_listeners_and_admins_are_not_artists(
        self, api_client, catalogue, listener, platform_admin
    ):
        assert search(api_client, "listener1")["artists"]["count"] == 0
        assert search(api_client, "admin1")["artists"]["count"] == 0

    def test_finds_listeners_as_users(self, api_client, catalogue, listener):
        body = search(api_client, "listener")
        assert body["users"] == {
            "count": 1,
            "results": [  # no email
                {
                    "id": listener.id,
                    "username": "listener1",
                    "display_name": "listener1",
                    "avatar_url": None,
                    "role": "listener",
                    "is_following": False,  # nobody is logged in
                }
            ],
        }

    def test_musicians_and_admins_are_not_in_users(
        self, api_client, catalogue, platform_admin
    ):
        assert search(api_client, "artist")["users"]["count"] == 0
        assert search(api_client, "admin1")["users"]["count"] == 0

    def test_users_are_not_found_by_email(self, api_client, listener):
        # listener1@example.com: "example" is only in the email
        assert search(api_client, "example")["users"]["count"] == 0

    def test_users_and_artists_are_found_by_display_name(self, api_client, listener, musician):
        User.objects.filter(pk=listener.pk).update(display_name="Ada Lovelace")
        User.objects.filter(pk=musician.pk).update(display_name="The Blue Band")
        assert names(search(api_client, "lovelace")["users"], "username") == ["listener1"]
        assert names(search(api_client, "blue band")["artists"], "username") == ["artist1"]

    def test_every_word_can_match_a_different_field(self, api_client, listener):
        # "ada" is in the display name, "listener" in the username
        User.objects.filter(pk=listener.pk).update(display_name="Ada")
        assert search(api_client, "ada listener")["users"]["count"] == 1

    def test_deactivated_accounts_are_hidden(self, api_client, catalogue, listener, musician):
        User.objects.filter(pk__in=[listener.pk, musician.pk]).update(is_active=False)
        assert search(api_client, "listener1")["users"]["count"] == 0
        assert search(api_client, "artist1")["artists"]["count"] == 0

    def test_song_matches_on_genre_and_album_title(self, api_client, catalogue):
        assert names(search(api_client, "jazz")["songs"]) == ["Blue Hour"]
        assert set(names(search(api_client, "nights")["songs"])) == {"Blue Hour", "Deep Blue"}

    def test_every_word_must_match(self, api_client, catalogue):
        assert names(search(api_client, "blue hour")["songs"]) == ["Blue Hour"]
        assert search(api_client, "blue sunrise")["songs"]["count"] == 0

    def test_case_is_ignored(self, api_client, catalogue):
        assert search(api_client, "SUNRISE")["songs"]["count"] == 1

    def test_song_result_shape(self, api_client, catalogue, musician):
        result = search(api_client, "blue hour")["songs"]["results"][0]
        assert result["artist"] == {"id": musician.id, "username": "artist1"}
        assert result["album_title"] == "Blue Nights"
        assert "audio_file" not in result

    def test_song_without_album(self, api_client, catalogue):
        result = search(api_client, "sunrise")["songs"]["results"][0]
        assert result["album"] is None
        assert result["album_title"] is None

    def test_album_song_count_skips_drafts(self, api_client, musician):
        album = Album.objects.create(title="Mixed", artist=musician)
        song(musician, "Out", album=album, track_number=1)
        song(musician, "Not yet", album=album, track_number=2, is_published=False)
        assert search(api_client, "mixed")["albums"]["results"][0]["song_count"] == 1


class TestRooms:
    def test_finds_live_public_rooms_by_name(self, api_client, listener, musician, catalogue):
        live = room(listener, "Blue Monday")
        live.current_song = catalogue["blue"]
        live.save()
        RoomParticipant.objects.create(room=live, user=musician)
        api_client.force_authenticate(listener)

        body = search(api_client, "monday")
        assert body["rooms"] == {
            "count": 1,
            "results": [{
                "id": live.id,
                "name": "Blue Monday",
                "host": {"id": listener.id, "username": "listener1"},
                "participant_count": 2,
                "capacity": 10,
                "current_song": {"id": catalogue["blue"].id, "title": "Blue Hour"},
            }],
        }

    def test_private_and_closed_rooms_are_hidden(self, api_client, listener):
        room(listener, "Blue secret", is_private=True, invite_token="tok")
        room(listener, "Blue gone", is_active=False)
        api_client.force_authenticate(listener)
        assert search(api_client, "blue")["rooms"]["count"] == 0

    def test_host_does_not_see_own_private_room(self, api_client, listener):
        room(listener, "Blue secret", is_private=True, invite_token="tok")
        api_client.force_authenticate(listener)
        assert search(api_client, "secret")["rooms"]["count"] == 0

    def test_anonymous_users_get_no_rooms(self, api_client, listener):
        room(listener, "Blue Monday")
        assert search(api_client, "monday")["rooms"] == {"count": 0, "results": []}

    def test_name_starting_with_query_comes_first(self, api_client, listener, musician):
        room(listener, "Late blue")
        room(musician, "Blue early")
        api_client.force_authenticate(listener)
        assert names(search(api_client, "blue")["rooms"], "name") == ["Blue early", "Late blue"]

    def test_room_without_song(self, api_client, listener):
        room(listener, "Quiet")
        api_client.force_authenticate(listener)
        assert search(api_client, "quiet")["rooms"]["results"][0]["current_song"] is None


class TestOneSection:
    """?type=<section>: one section, paginated (See-all pages, WBS-4.7 user search)."""

    def page(self, api_client, q, **params):
        response = api_client.get(SEARCH, {"q": q, **params})
        assert response.status_code == 200, response.content
        return response.json()

    def test_users_are_paginated(self, api_client):
        for i in range(25):
            User.objects.create_user(username=f"fan{i:02}", email=f"fan{i}@example.com")
        first = self.page(api_client, "fan", type="user")
        assert set(first) == {"count", "next", "previous", "results"}
        assert first["count"] == 25
        assert len(first["results"]) == 20  # default page size
        assert first["previous"] is None
        assert "type=user" in first["next"] and "page=2" in first["next"]

        second = self.page(api_client, "fan", type="user", page=2)
        assert [u["username"] for u in second["results"]] == [f"fan{i}" for i in range(20, 25)]
        assert second["next"] is None

    def test_page_size(self, api_client, musician):
        for i in range(8):
            song(musician, f"Track {i}")
        body = self.page(api_client, "track", type="song", page_size=3)
        assert body["count"] == 8
        assert len(body["results"]) == 3

    def test_same_matching_and_order_as_overview(self, api_client, catalogue):
        overview = search(api_client, "blue")["songs"]["results"]
        assert self.page(api_client, "blue", type="song")["results"] == overview

    @pytest.mark.parametrize("section", ["song", "album", "artist", "room", "user", "person"])
    def test_every_section_works(self, api_client, catalogue, listener, section):
        room(listener, "Blue room")
        api_client.force_authenticate(listener)
        body = self.page(api_client, "blue", type=section)
        assert body["count"] == len(body["results"])

    def test_rooms_need_login(self, api_client, listener):
        room(listener, "Blue room")
        assert self.page(api_client, "blue", type="room")["count"] == 0

    @pytest.mark.parametrize("plural", ["songs", "users"])
    def test_type_is_singular(self, api_client, plural):
        assert api_client.get(SEARCH, {"q": "x", "type": plural}).status_code == 400

    def test_drafts_never_appear(self, api_client, catalogue, listener):
        api_client.force_authenticate(listener)
        titles = [s["title"] for s in self.page(api_client, "blue", type="song")["results"]]
        assert "Blue Draft" not in titles

    def test_blank_query_is_an_empty_page(self, api_client, listener):
        body = self.page(api_client, "", type="user")
        assert body == {"count": 0, "next": None, "previous": None, "results": []}

    def test_unknown_type_is_rejected(self, api_client):
        response = api_client.get(SEARCH, {"q": "x", "type": "playlists"})
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "validation_error"

    def test_page_past_the_end_is_not_found(self, api_client, listener):
        response = api_client.get(SEARCH, {"q": "listener", "type": "user", "page": 5})
        assert response.status_code == 404


class TestAlbumVisibility:
    """An album shows up only when at least one of its songs is visible."""

    @pytest.fixture
    def draft_album(self, musician):
        album = Album.objects.create(title="Secret Album", artist=musician)
        song(musician, "Unreleased", album=album, track_number=1, is_published=False)
        return album

    def test_album_of_drafts_is_hidden(self, api_client, draft_album, listener):
        assert search(api_client, "secret")["albums"]["count"] == 0
        api_client.force_authenticate(listener)
        assert search(api_client, "secret")["albums"]["count"] == 0

    def test_empty_album_is_hidden(self, api_client, musician):
        Album.objects.create(title="Empty", artist=musician)
        assert search(api_client, "empty")["albums"]["count"] == 0

    def test_owner_sees_own_album_of_drafts(self, api_client, draft_album, musician):
        api_client.force_authenticate(musician)
        assert names(search(api_client, "secret")["albums"]) == ["Secret Album"]

    def test_admin_sees_every_album(self, api_client, draft_album, platform_admin):
        Album.objects.create(title="Secret Empty", artist=draft_album.artist)
        api_client.force_authenticate(platform_admin)
        assert search(api_client, "secret")["albums"]["count"] == 2

    def test_album_counted_once(self, api_client, catalogue):
        # Blue Nights has two published songs: one row, not two
        assert search(api_client, "nights")["albums"]["count"] == 1


class TestVisibility:
    def test_drafts_are_hidden_from_others(self, api_client, catalogue, listener):
        api_client.force_authenticate(listener)
        assert "Blue Draft" not in names(search(api_client, "blue")["songs"])

    def test_anonymous_cannot_see_drafts(self, api_client, catalogue):
        assert "Blue Draft" not in names(search(api_client, "draft")["songs"])

    def test_owner_sees_own_draft(self, api_client, catalogue, musician):
        api_client.force_authenticate(musician)
        assert "Blue Draft" in names(search(api_client, "blue")["songs"])


class TestRankingAndLimits:
    def test_names_starting_with_the_query_come_first(self, api_client, catalogue):
        # "Deep Blue" contains "blue"; "Blue Hour" starts with it.
        assert names(search(api_client, "blue")["songs"]) == ["Blue Hour", "Deep Blue"]

    def test_exact_match_comes_first(self, api_client, musician):
        song(musician, "Blue Angel")
        song(musician, "blue")  # exact (any case); sorts after "Blue Angel" by title alone
        song(musician, "Deep Blue")
        assert names(search(api_client, "BLUE")["songs"]) == ["blue", "Blue Angel", "Deep Blue"]

    def test_exact_artist_beats_more_songs(self, api_client, musician):
        busy = User.objects.create_user("artist10", "a10@example.com", role=User.Role.MUSICIAN)
        for i in range(3):
            song(busy, f"Hit {i}")
        song(musician, "Only one")
        # artist10 has more songs, but "artist1" is the exact name
        assert names(search(api_client, "artist1")["artists"], "username") == [
            "artist1",
            "artist10",
        ]

    def test_title_match_beats_artist_name_match(self, api_client, musician):
        radio = User.objects.create_user("radiohead", "r@example.com", role=User.Role.MUSICIAN)
        song(radio, "Airbag")  # matches only through the artist name
        song(musician, "Radio Song")  # title starts with "rad"
        assert names(search(api_client, "rad")["songs"]) == ["Radio Song", "Airbag"]

    def test_limit_caps_results_but_count_is_total(self, api_client, musician):
        for i in range(8):
            song(musician, f"Track {i}")
        body = search(api_client, "track", limit=3)
        assert body["songs"]["count"] == 8
        assert len(body["songs"]["results"]) == 3

    def test_default_limit_is_five(self, api_client, musician):
        for i in range(8):
            song(musician, f"Track {i}")
        assert len(search(api_client, "track")["songs"]["results"]) == 5

    @pytest.mark.parametrize("limit", ["0", "21", "abc"])
    def test_invalid_limit_is_rejected(self, api_client, limit):
        response = api_client.get(SEARCH, {"q": "x", "limit": limit})
        assert response.status_code == 400
        error = response.json()["error"]  # WBS-1.6 error format
        assert error["code"] == "validation_error"
        assert "limit" in error["message"]

    def test_too_long_query_is_rejected(self, api_client):
        assert api_client.get(SEARCH, {"q": "x" * 101}).status_code == 400


class TestEmptyQuery:
    @pytest.mark.parametrize("params", [{}, {"q": ""}, {"q": "   "}])
    def test_blank_query_returns_empty_sections(self, api_client, catalogue, params):
        body = api_client.get(SEARCH, params).json()
        empty = {"count": 0, "results": []}
        assert body == {
            "query": "",
            "songs": empty,
            "albums": empty,
            "artists": empty,
            "rooms": empty,
            "users": empty,
        }

    def test_no_match(self, api_client, catalogue):
        body = search(api_client, "zzz")
        assert body["songs"]["count"] == body["albums"]["count"] == 0


PERSON_KEYS = {"id", "username", "display_name", "avatar_url", "role", "is_following"}


def follow(follower, followee):
    from apps.profiles.models import Follow

    return Follow.objects.create(follower=follower, followee=followee)


@pytest.fixture
def other_listener(db):
    return User.objects.create_user(username="listener2", email="listener2@example.com")


class TestPeopleAndFollowState:
    """WBS-4.3 / 4.7: people search (?type=person) and the caller's follow state."""

    def test_people_are_listeners_and_musicians_but_not_admins(
        self, api_client, listener, musician, platform_admin
    ):
        body = search(api_client, "1", type="person")
        assert sorted(names(body, "username")) == ["artist1", "listener1"]
        assert set(body) == {"count", "next", "previous", "results"}
        assert all(set(item) == PERSON_KEYS for item in body["results"])

    def test_role_filter(self, api_client, listener, musician):
        assert names(search(api_client, "1", type="person", role="musician"), "username") == [
            "artist1"
        ]
        assert names(search(api_client, "1", type="person", role="listener"), "username") == [
            "listener1"
        ]

    def test_unknown_role_is_rejected(self, api_client):
        response = api_client.get(SEARCH, {"q": "a", "type": "person", "role": "admin"})
        assert response.status_code == 400
        error = response.json()["error"]
        assert error["code"] == "validation_error"
        assert "role" in error["fields"]  # not just "type is not a valid choice"

    def test_the_caller_is_left_out(self, api_client, listener, musician):
        api_client.force_authenticate(listener)
        assert names(search(api_client, "1", type="person"), "username") == ["artist1"]

    def test_the_caller_is_left_out_of_user_search_too(
        self, api_client, listener, other_listener
    ):
        api_client.force_authenticate(listener)
        assert names(search(api_client, "listener", type="user"), "username") == ["listener2"]

    def test_is_following_shows_who_the_caller_follows(
        self, api_client, listener, musician, other_musician
    ):
        follow(listener, musician)
        api_client.force_authenticate(listener)
        state = {
            item["username"]: item["is_following"]
            for item in search(api_client, "artist", type="person")["results"]
        }
        assert state == {"artist1": True, "artist2": False}

    def test_is_following_in_the_overview(self, api_client, listener, other_listener, musician):
        follow(listener, musician)
        follow(listener, other_listener)
        api_client.force_authenticate(listener)
        body = search(api_client, "1")
        assert [a["is_following"] for a in body["artists"]["results"]] == [True]
        body = search(api_client, "listener")
        assert [(u["username"], u["is_following"]) for u in body["users"]["results"]] == [
            ("listener2", True)  # the caller is not in their own overview
        ]

    def test_exact_names_come_first(self, api_client):
        for name in ("zedband", "zed", "zedd"):
            User.objects.create_user(username=name, email=f"{name}@example.com")
        body = search(api_client, "zed", type="person")
        assert names(body, "username")[0] == "zed"

    def test_people_are_paginated(self, api_client):
        for i in range(25):
            User.objects.create_user(username=f"fan{i:02}", email=f"fan{i}@example.com")
        first = search(api_client, "fan", type="person")
        assert first["count"] == 25 and len(first["results"]) == 20
        assert "type=person" in first["next"]

    def test_empty_query_gives_an_empty_page(self, api_client, listener):
        body = search(api_client, "", type="person")
        assert body["count"] == 0 and body["results"] == []

    def test_the_overview_has_no_people_section(self, api_client):
        assert "people" not in search(api_client, "a")

    def test_follow_state_does_not_add_queries(
        self, api_client, listener, django_assert_max_num_queries
    ):
        for i in range(12):
            other = User.objects.create_user(username=f"fan{i:02}", email=f"fan{i}@example.com")
            follow(listener, other)
        api_client.force_authenticate(listener)
        with django_assert_max_num_queries(4):  # count + results (+ caller lookups)
            search(api_client, "fan", type="person")


def test_query_count_is_fixed(api_client, musician, listener, django_assert_max_num_queries):
    album = Album.objects.create(title="Long Album", artist=musician)
    for i in range(15):
        song(musician, f"Long {i}", album=album, track_number=i + 1)
    User.objects.create_user(username="longname", email="l@example.com", role=User.Role.MUSICIAN)
    User.objects.create_user(username="longlistener", email="ll@example.com")
    for i in range(3):
        room(listener, f"Long room {i}")
    api_client.force_authenticate(listener)
    # count + top results, per section, + the songs' genres
    with django_assert_max_num_queries(11):
        search(api_client, "long", limit=20)


def test_responds_under_500ms_with_demo_sized_data(api_client, listener):
    """Plan NFR: search responses < 500 ms with demo data."""
    artists = [
        User.objects.create_user(f"band{i}", f"band{i}@example.com", role=User.Role.MUSICIAN)
        for i in range(10)
    ]
    for i in range(30):
        Album.objects.create(title=f"Track album {i}", artist=artists[i % 10])
    for i in range(300):
        song(artists[i % 10], f"Track {i}", genres=[["pop", "rock", "jazz"][i % 3]])
    for i in range(100):
        User.objects.create_user(f"trackfan{i}", f"fan{i}@example.com")
    for i in range(20):
        room(listener, f"Track room {i}")
    api_client.force_authenticate(listener)

    start = time.perf_counter()
    response = api_client.get(SEARCH, {"q": "track", "limit": 20})
    elapsed = time.perf_counter() - start
    assert response.status_code == 200
    assert elapsed < 0.5, f"search took {elapsed:.3f}s"
