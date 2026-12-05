"""
Room access and capacity over REST (WBS-9.3): FR-49 capacity, FR-50/FR-57
public and invite-only private rooms, FR-51 search, FR-65 join approval.
Written before the code (test-first). The WebSocket side of join requests is
in test_join_requests.py.

v4 rules: private rooms have no password; their invite token is the only way
in, and they never appear in the room list or search. With auto-approve off,
the host approves each joiner. Friends need an invite like everyone else.
"""
import pytest
from django.conf import settings
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.rooms import services
from apps.rooms.models import JoinRequest, Room, RoomParticipant

pytestmark = pytest.mark.django_db

ROOMS = reverse("rooms:room-list")


def detail(room_id):
    return reverse("rooms:room-detail", args=[room_id])


def join(room_id):
    return reverse("rooms:room-join", args=[room_id])


def client_for(user):
    client = APIClient()
    client.force_authenticate(user)
    return client


def make_user(n):
    return User.objects.create_user(f"user{n}", f"user{n}@example.com", "pw-123456!")


def error_code(response):
    """Read the stable error code from the API error envelope."""
    return response.json()["error"]["code"]


def create(user, **fields):
    response = client_for(user).post(ROOMS, {"name": "Friday Night", **fields}, format="json")
    assert response.status_code == status.HTTP_201_CREATED, response.data
    return response.json()


@pytest.fixture
def friend(db):
    return User.objects.create_user("friend1", "friend1@example.com", "pw-123456!")


# --------------------------------------------------------------------------
# Creating public and private rooms (FR-50)
# --------------------------------------------------------------------------
class TestCreate:
    def test_rooms_are_public_with_auto_approve_by_default(self, listener):
        room = create(listener)
        assert room["is_private"] is False
        assert room["auto_approve"] is True
        assert room["invite_token"] is None

    def test_private_room_gets_an_invite_token_for_the_host(self, listener):
        room = create(listener, is_private=True)
        assert room["is_private"] is True
        assert len(room["invite_token"]) >= 16

    def test_each_private_room_gets_its_own_token(self, listener):
        first = create(listener, is_private=True)
        second = create(listener, is_private=True)
        assert first["invite_token"] != second["invite_token"]

    def test_no_password_field(self, listener):
        """v4 removed room passwords; a stray password is ignored, not stored."""
        room = create(listener, is_private=True, password="hunter2")
        assert "password" not in room


# --------------------------------------------------------------------------
# Listing, search and room pages (FR-50, FR-51)
# --------------------------------------------------------------------------
class TestVisibility:
    def test_private_rooms_never_appear_in_the_list(self, listener, friend):
        create(listener, name="Open")
        create(listener, name="Secret", is_private=True)
        names = [r["name"] for r in client_for(friend).get(ROOMS).json()["results"]]
        assert names == ["Open"]

    def test_not_even_for_their_host(self, listener):
        """The list is for discovering rooms; you reach your own private room by its link."""
        create(listener, name="Secret", is_private=True)
        assert client_for(listener).get(ROOMS).json()["results"] == []

    def test_search_matches_part_of_the_name_ignoring_case(self, listener, friend):
        create(listener, name="Friday Night")
        create(listener, name="Sunday Jazz")
        create(listener, name="friday secret", is_private=True)
        response = client_for(friend).get(ROOMS, {"search": "FRI"})
        assert [r["name"] for r in response.json()["results"]] == ["Friday Night"]

    def test_empty_search_lists_everything(self, listener, friend):
        create(listener, name="A")
        create(listener, name="B")
        response = client_for(friend).get(ROOMS, {"search": ""})
        assert len(response.json()["results"]) == 2

    def test_private_room_page_is_hidden_from_outsiders(self, listener, friend):
        room = create(listener, is_private=True)
        response = client_for(friend).get(detail(room["id"]))
        assert response.status_code == status.HTTP_404_NOT_FOUND

    def test_private_room_page_opens_with_the_invite(self, listener, friend):
        """The invite-link page shows the room before you join."""
        room = create(listener, is_private=True)
        response = client_for(friend).get(detail(room["id"]), {"invite": room["invite_token"]})
        assert response.status_code == status.HTTP_200_OK
        assert response.json()["name"] == "Friday Night"
        assert response.json()["invite_token"] is None  # only the host sees the token

    def test_private_room_page_opens_for_participants(self, listener, friend):
        room = create(listener, is_private=True)
        client_for(friend).post(join(room["id"]), {"invite": room["invite_token"]}, format="json")
        assert client_for(friend).get(detail(room["id"])).status_code == status.HTTP_200_OK

    def test_host_sees_the_invite_token_on_the_room_page(self, listener):
        room = create(listener, is_private=True)
        page = client_for(listener).get(detail(room["id"])).json()
        assert page["invite_token"] == room["invite_token"]


# --------------------------------------------------------------------------
# Joining a private room (FR-57, FR-65)
# --------------------------------------------------------------------------
class TestPrivateJoin:
    @pytest.mark.parametrize("body", [{}, {"invite": "wrong-token"}])
    def test_without_the_right_invite_looks_like_no_room(self, listener, friend, body):
        room = create(listener, is_private=True)
        response = client_for(friend).post(join(room["id"]), body, format="json")
        assert response.status_code == status.HTTP_404_NOT_FOUND
        assert error_code(response) == "room_private"
        assert not RoomParticipant.objects.filter(user=friend).exists()

    def test_with_the_invite_and_auto_approve_you_are_in(self, listener, friend):
        room = create(listener, is_private=True)
        response = client_for(friend).post(
            join(room["id"]), {"invite": room["invite_token"]}, format="json"
        )
        assert response.status_code == status.HTTP_200_OK
        assert response.json()["participant_count"] == 2

    def test_friends_need_the_invite_too(self, listener, friend):
        """v4: being friends gives no way into a private room."""
        room = create(listener, is_private=True)
        response = client_for(friend).post(join(room["id"]))
        assert response.status_code == status.HTTP_404_NOT_FOUND

    def test_participants_rejoin_without_the_invite(self, listener, friend):
        """Rejoining (e.g. after reopening the app) is harmless, as for public rooms."""
        room = create(listener, is_private=True)
        client_for(friend).post(join(room["id"]), {"invite": room["invite_token"]}, format="json")
        response = client_for(friend).post(join(room["id"]))
        assert response.status_code == status.HTTP_200_OK

    def test_the_invite_is_not_needed_for_public_rooms(self, listener, friend):
        room = create(listener, auto_approve=False)  # ignored for public rooms
        response = client_for(friend).post(join(room["id"]))
        assert response.status_code == status.HTTP_200_OK


class TestJoinRequests:
    def test_without_auto_approve_the_join_waits_for_the_host(self, listener, friend):
        room = create(listener, is_private=True, auto_approve=False)
        response = client_for(friend).post(
            join(room["id"]), {"invite": room["invite_token"]}, format="json"
        )
        assert response.status_code == status.HTTP_202_ACCEPTED
        body = response.json()
        assert body["status"] == "pending"
        request = JoinRequest.objects.get(pk=body["request_id"])
        assert (request.user, request.room_id) == (friend, room["id"])
        assert not RoomParticipant.objects.filter(user=friend).exists()

    def test_asking_twice_keeps_one_request(self, listener, friend):
        room = create(listener, is_private=True, auto_approve=False)
        body = {"invite": room["invite_token"]}
        first = client_for(friend).post(join(room["id"]), body, format="json").json()
        second = client_for(friend).post(join(room["id"]), body, format="json").json()
        assert first["request_id"] == second["request_id"]
        assert JoinRequest.objects.count() == 1

    def test_joiner_can_cancel_their_request(self, listener, friend):
        room = create(listener, is_private=True, auto_approve=False)
        client_for(friend).post(join(room["id"]), {"invite": room["invite_token"]}, format="json")
        response = client_for(friend).delete(join(room["id"]))
        assert response.status_code == status.HTTP_204_NO_CONTENT
        assert not JoinRequest.objects.exists()

    def test_cancelling_without_a_request_is_harmless(self, listener, friend):
        room = create(listener)
        assert client_for(friend).delete(join(room["id"])).status_code == 204

    def test_closing_the_room_drops_pending_requests(self, listener, friend):
        room = create(listener, is_private=True, auto_approve=False)
        client_for(friend).post(join(room["id"]), {"invite": room["invite_token"]}, format="json")
        services.leave_room(room_id=room["id"], user=listener)
        assert not JoinRequest.objects.exists()


# --------------------------------------------------------------------------
# Capacity (FR-49): at most 10 people, host included
# --------------------------------------------------------------------------
class TestCapacity:
    def test_the_limit_is_ten(self):
        assert settings.ROOM_CAPACITY == 10

    def test_eleventh_person_is_turned_away(self, listener):
        room = create(listener)
        for n in range(9):
            assert client_for(make_user(n)).post(join(room["id"])).status_code == 200
        response = client_for(make_user(99)).post(join(room["id"]))
        assert response.status_code == status.HTTP_409_CONFLICT
        assert error_code(response) == "room_full"
        assert RoomParticipant.objects.filter(room_id=room["id"]).count() == 10

    def test_a_place_frees_up_when_someone_leaves(self, listener):
        room = create(listener)
        people = [make_user(n) for n in range(9)]
        for person in people:
            client_for(person).post(join(room["id"]))
        services.leave_room(room_id=room["id"], user=people[0])
        assert client_for(make_user(99)).post(join(room["id"])).status_code == 200

    def test_people_already_inside_can_rejoin_a_full_room(self, listener):
        room = create(listener)
        people = [make_user(n) for n in range(9)]
        for person in people:
            client_for(person).post(join(room["id"]))
        assert client_for(people[0]).post(join(room["id"])).status_code == 200

    def test_full_private_room_is_also_full_for_invitees(self, listener):
        room = create(listener, is_private=True)
        body = {"invite": room["invite_token"]}
        for n in range(9):
            client_for(make_user(n)).post(join(room["id"]), body, format="json")
        response = client_for(make_user(99)).post(join(room["id"]), body, format="json")
        assert error_code(response) == "room_full"

    def test_a_full_room_takes_no_new_requests(self, listener):
        room = create(listener, is_private=True, auto_approve=False)
        for n in range(9):
            services.join_room(room_id=room["id"], user=make_user(n), approved=True)
        response = client_for(make_user(99)).post(
            join(room["id"]), {"invite": room["invite_token"]}, format="json"
        )
        assert response.status_code == status.HTTP_409_CONFLICT
        assert not JoinRequest.objects.exists()

    def test_list_shows_capacity(self, listener, friend):
        create(listener)
        [entry] = client_for(friend).get(ROOMS).json()["results"]
        assert entry["capacity"] == 10


@pytest.mark.django_db(transaction=True)
@pytest.mark.skipif(
    settings.DATABASES["default"]["ENGINE"].endswith("sqlite3"),
    reason="SQLite cannot lock rows; run with DATABASE_URL pointing at PostgreSQL",
)
def test_two_people_racing_for_the_last_place(listener):
    """Only one of two simultaneous joins gets the tenth place (row lock)."""
    from concurrent.futures import ThreadPoolExecutor

    from django.db import connection

    room = services.create_room(host=listener, name="Race")
    for n in range(8):
        services.join_room(room_id=room.id, user=make_user(n))
    racers = [make_user(98), make_user(99)]

    def try_join(user):
        try:
            services.join_room(room_id=room.id, user=user)
            return "in"
        except services.RoomFull:
            return "full"
        finally:
            connection.close()

    with ThreadPoolExecutor(2) as pool:
        results = sorted(pool.map(try_join, racers))
    assert results == ["full", "in"]
    assert Room.objects.get(pk=room.id).participants.count() == 10


# WBS-9.5: Invite link regeneration (FR-57).

def invite_endpoint(room_id):
    return f"/api/rooms/{room_id}/invite-token/"


class TestInviteLinks:
    def test_host_can_rotate_invite_and_old_link_stops_working(self, listener, friend):
        room = create(listener, is_private=True)
        old_token = room["invite_token"]
        host_client = client_for(listener)

        response = host_client.post(invite_endpoint(room["id"]))

        assert response.status_code == 200
        new_token = response.json()["invite_token"]
        assert new_token != old_token
        assert len(new_token) >= 16

        assert host_client.get(detail(room["id"])).json()["invite_token"] == new_token

        guest = client_for(friend)

        assert guest.get(
            detail(room["id"]), {"invite": old_token}
        ).status_code == 404

        rejected = guest.post(
            join(room["id"]), {"invite": old_token}, format="json"
        )
        assert rejected.status_code == 404
        assert error_code(rejected) == "room_private"

        assert guest.get(
            detail(room["id"]), {"invite": new_token}
        ).status_code == 200

        accepted = guest.post(
            join(room["id"]), {"invite": new_token}, format="json"
        )
        assert accepted.status_code == 200
        assert accepted.json()["invite_token"] is None

    def test_rotation_preserves_existing_membership(self, listener, friend):
        room = create(listener, is_private=True)
        guest = client_for(friend)

        assert guest.post(
            join(room["id"]),
            {"invite": room["invite_token"]},
            format="json",
        ).status_code == 200

        assert client_for(listener).post(
            invite_endpoint(room["id"])
        ).status_code == 200

        assert guest.get(detail(room["id"])).status_code == 200
        assert guest.post(join(room["id"])).status_code == 200

        assert RoomParticipant.objects.filter(
            room_id=room["id"]
        ).count() == 2

    def test_participant_cannot_rotate_invite(self, listener, friend):
        room = create(listener, is_private=True)
        guest = client_for(friend)

        guest.post(
            join(room["id"]),
            {"invite": room["invite_token"]},
            format="json",
        )

        response = guest.post(invite_endpoint(room["id"]))

        assert response.status_code == 403
        assert error_code(response) == "not_host"
        assert Room.objects.get(pk=room["id"]).invite_token == room["invite_token"]

    def test_outsider_cannot_rotate_invite(self, listener, friend):
        room = create(listener, is_private=True)

        response = client_for(friend).post(invite_endpoint(room["id"]))

        assert response.status_code == 404
        assert error_code(response) == "room_private"

    def test_public_room_has_no_invite_token(self, listener):
        room = create(listener)

        response = client_for(listener).post(invite_endpoint(room["id"]))

        assert response.status_code == 409
        assert error_code(response) == "room_not_private"
        assert Room.objects.get(pk=room["id"]).invite_token is None

    def test_closed_room_cannot_rotate_invite(self, listener):
        room = create(listener, is_private=True)
        services.leave_room(room_id=room["id"], user=listener)

        response = client_for(listener).post(invite_endpoint(room["id"]))

        assert response.status_code == 404

    def test_rotation_preserves_pending_join_requests(self, listener, friend):
        room = create(listener, is_private=True, auto_approve=False)

        response = client_for(friend).post(
            join(room["id"]),
            {"invite": room["invite_token"]},
            format="json",
        )
        assert response.status_code == 202
        request_id = response.json()["request_id"]

        assert client_for(listener).post(
            invite_endpoint(room["id"])
        ).status_code == 200

        assert JoinRequest.objects.filter(pk=request_id).exists()

        services.decide_join_request(
            room_id=room["id"],
            request_id=request_id,
            host=listener,
            approve=True,
        )

        assert RoomParticipant.objects.filter(
            room_id=room["id"], user=friend
        ).exists()

    def test_new_invite_does_not_bypass_capacity(self, listener, friend):
        room = create(listener, is_private=True)

        for n in range(9):
            services.join_room(
                room_id=room["id"],
                user=make_user(n),
                approved=True,
            )

        response = client_for(listener).post(invite_endpoint(room["id"]))
        assert response.status_code == 200

        result = client_for(friend).post(
            join(room["id"]),
            {"invite": response.json()["invite_token"]},
            format="json",
        )

        assert result.status_code == 409
        assert error_code(result) == "room_full"

    def test_new_host_can_rotate_invite(self, listener, friend):
        room = create(listener, is_private=True)

        services.join_room(
            room_id=room["id"], user=friend, approved=True
        )
        services.leave_room(room_id=room["id"], user=listener)

        response = client_for(friend).post(invite_endpoint(room["id"]))

        assert response.status_code == 200
        assert response.json()["invite_token"] != room["invite_token"]

        assert client_for(listener).post(
            invite_endpoint(room["id"])
        ).status_code == 404

    def test_invalid_unicode_invite_is_rejected(self, listener, friend):
        room = create(listener, is_private=True)

        response = client_for(friend).post(
            join(room["id"]),
            {"invite": "invalid-é-token"},
            format="json",
        )

        assert response.status_code == 404
        assert error_code(response) == "room_private"
