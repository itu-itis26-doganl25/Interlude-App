"""
Combined search tests (WBS-7.1): songs, albums, artists, live rooms and users
in one request, or one section paginated with ?type= (also WBS-4.7 user search).
"""
import pytest
from django.core.files.uploadedfile import SimpleUploadedFile

from apps.accounts.models import User
from apps.catalogue.models import Album, Song
from apps.rooms.models import Room, RoomParticipant

pytestmark = pytest.mark.django_db

SEARCH = "/api/catalogue/search/"


def song(artist, title, **kwargs):
    kwargs.setdefault("is_published", True)
    kwargs.setdefault("rights_confirmed", kwargs["is_published"])
    audio = SimpleUploadedFile("t.mp3", b"\x00", content_type="audio/mpeg")
    return Song.objects.create(artist=artist, title=title, audio_file=audio, **kwargs)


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
        "blue": song(musician, "Blue Hour", genre="jazz", album=album, track_number=1),
        "deep": song(musician, "Deep Blue", genre="rock", album=album, track_number=2),
        "sun": song(other_musician, "Sunrise", genre="pop"),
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
            "results": [{"id": listener.id, "username": "listener1"}],  # no email
        }

    def test_musicians_and_admins_are_not_in_users(
        self, api_client, catalogue, platform_admin
    ):
        assert search(api_client, "artist")["users"]["count"] == 0
        assert search(api_client, "admin1")["users"]["count"] == 0

    def test_users_are_not_found_by_email(self, api_client, listener):
        # listener1@example.com: "example" is only in the email
        assert search(api_client, "example")["users"]["count"] == 0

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
        first = self.page(api_client, "fan", type="users")
        assert set(first) == {"count", "next", "previous", "results"}
        assert first["count"] == 25
        assert len(first["results"]) == 20  # default page size
        assert first["previous"] is None
        assert "type=users" in first["next"] and "page=2" in first["next"]

        second = self.page(api_client, "fan", type="users", page=2)
        assert [u["username"] for u in second["results"]] == [f"fan{i}" for i in range(20, 25)]
        assert second["next"] is None

    def test_page_size(self, api_client, musician):
        for i in range(8):
            song(musician, f"Track {i}")
        body = self.page(api_client, "track", type="songs", page_size=3)
        assert body["count"] == 8
        assert len(body["results"]) == 3

    def test_same_matching_and_order_as_overview(self, api_client, catalogue):
        overview = search(api_client, "blue")["songs"]["results"]
        assert self.page(api_client, "blue", type="songs")["results"] == overview

    @pytest.mark.parametrize("section", ["songs", "albums", "artists", "rooms", "users"])
    def test_every_section_works(self, api_client, catalogue, listener, section):
        room(listener, "Blue room")
        api_client.force_authenticate(listener)
        body = self.page(api_client, "blue", type=section)
        assert body["count"] == len(body["results"])

    def test_rooms_need_login(self, api_client, listener):
        room(listener, "Blue room")
        assert self.page(api_client, "blue", type="rooms")["count"] == 0

    def test_blank_query_is_an_empty_page(self, api_client, listener):
        body = self.page(api_client, "", type="users")
        assert body == {"count": 0, "next": None, "previous": None, "results": []}

    def test_unknown_type_is_rejected(self, api_client):
        response = api_client.get(SEARCH, {"q": "x", "type": "playlists"})
        assert response.status_code == 400
        assert response.json()["error"]["code"] == "validation_error"

    def test_page_past_the_end_is_not_found(self, api_client, listener):
        response = api_client.get(SEARCH, {"q": "listener", "type": "users", "page": 5})
        assert response.status_code == 404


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


def test_query_count_is_fixed(api_client, musician, listener, django_assert_max_num_queries):
    album = Album.objects.create(title="Long Album", artist=musician)
    for i in range(15):
        song(musician, f"Long {i}", album=album, track_number=i + 1)
    User.objects.create_user(username="longname", email="l@example.com", role=User.Role.MUSICIAN)
    User.objects.create_user(username="longlistener", email="ll@example.com")
    for i in range(3):
        room(listener, f"Long room {i}")
    api_client.force_authenticate(listener)
    with django_assert_max_num_queries(10):  # count + top results, per section
        search(api_client, "long", limit=20)
