"""
Playlist visibility: private (default), public (anyone logged in can open and
save it, e.g. from a link) and public + shown on the owner's profile (FR-48).
"""

import pytest
from django.db import IntegrityError
from django.urls import reverse

from apps.playlists.models import Playlist

pytestmark = pytest.mark.django_db

PLAYLISTS = reverse("playlists:playlist-list")


def detail(playlist_id: int) -> str:
    return reverse("playlists:playlist-detail", args=[playlist_id])


def profile(user_id: int) -> str:
    return reverse("playlists:playlist-for-user", args=[user_id])


def make(owner, name="Mix", public=False, displayed=False) -> Playlist:
    return Playlist.objects.create(
        owner=owner, name=name, is_public=public, is_displayed=displayed
    )


def visibility(playlist: Playlist) -> tuple[bool, bool]:
    playlist.refresh_from_db()
    return playlist.is_public, playlist.is_displayed


# --- Who can open it ---------------------------------------------------------------


@pytest.mark.parametrize(
    "public, displayed, others_can_open, on_profile",
    [
        (False, False, False, False),  # private
        (True, False, True, False),  # public, e.g. shared by link
        (True, True, True, True),  # public and on the profile
    ],
)
def test_each_state(
    client_for, owner, other_user, public, displayed, others_can_open, on_profile
):
    playlist = make(owner, public=public, displayed=displayed)
    client = client_for(other_user)

    assert (client.get(detail(playlist.id)).status_code == 200) is others_can_open
    listed = [p["id"] for p in client.get(profile(owner.id)).data["results"]]
    assert (playlist.id in listed) is on_profile
    # The owner always sees their own playlist.
    assert client_for(owner).get(detail(playlist.id)).status_code == 200


def test_new_playlists_are_private(client_for, owner):
    response = client_for(owner).post(PLAYLISTS, {"name": "Focus"}, format="json")
    assert (response.data["is_public"], response.data["is_displayed"]) == (False, False)


def test_responses_carry_both_flags(client_for, owner):
    playlist = make(owner, public=True)
    body = client_for(owner).get(detail(playlist.id)).data
    assert (body["is_public"], body["is_displayed"]) == (True, False)


# --- Changing it -----------------------------------------------------------------------


def test_make_public_without_showing_on_profile(client_for, owner):
    playlist = make(owner)
    response = client_for(owner).patch(detail(playlist.id), {"is_public": True}, format="json")
    assert response.status_code == 200
    assert visibility(playlist) == (True, False)


def test_show_a_public_playlist_on_profile(client_for, owner):
    playlist = make(owner, public=True)
    response = client_for(owner).patch(
        detail(playlist.id), {"is_displayed": True}, format="json"
    )
    assert response.status_code == 200
    assert visibility(playlist) == (True, True)


def test_private_playlist_cannot_be_shown_on_profile(client_for, owner):
    playlist = make(owner)
    response = client_for(owner).patch(
        detail(playlist.id), {"is_displayed": True}, format="json"
    )
    assert response.status_code == 400
    assert "public" in response.json()["error"]["fields"]["is_displayed"][0]
    assert visibility(playlist) == (False, False)


def test_cannot_create_shown_but_private(client_for, owner):
    response = client_for(owner).post(
        PLAYLISTS, {"name": "Odd", "is_displayed": True}, format="json"
    )
    assert response.status_code == 400
    assert not Playlist.objects.exists()


def test_public_and_shown_in_one_request(client_for, owner):
    playlist = make(owner)
    response = client_for(owner).patch(
        detail(playlist.id), {"is_public": True, "is_displayed": True}, format="json"
    )
    assert response.status_code == 200
    assert visibility(playlist) == (True, True)


def test_making_private_also_takes_it_off_the_profile(client_for, owner, other_user):
    playlist = make(owner, public=True, displayed=True)
    response = client_for(owner).patch(detail(playlist.id), {"is_public": False}, format="json")
    assert response.status_code == 200
    assert response.data["is_displayed"] is False
    assert visibility(playlist) == (False, False)
    assert client_for(other_user).get(detail(playlist.id)).status_code == 404


def test_taking_off_the_profile_keeps_it_public(client_for, owner, other_user):
    playlist = make(owner, public=True, displayed=True)
    client_for(owner).patch(detail(playlist.id), {"is_displayed": False}, format="json")
    assert visibility(playlist) == (True, False)
    assert client_for(other_user).get(detail(playlist.id)).status_code == 200


def test_database_rejects_shown_but_private(owner):
    with pytest.raises(IntegrityError):
        make(owner, public=False, displayed=True)


# --- Page size (My library loads 10 at a time) -------------------------------------


def test_own_playlists_accept_a_page_size(client_for, owner):
    for number in range(12):
        make(owner, name=f"Mix {number}")
    client = client_for(owner)

    first = client.get(PLAYLISTS, {"page_size": 10}).data
    second = client.get(PLAYLISTS, {"page_size": 10, "page": 2}).data

    assert first["count"] == 12
    assert len(first["results"]) == 10
    assert len(second["results"]) == 2
    # Newest first, no overlap between pages.
    names = [p["name"] for p in first["results"] + second["results"]]
    assert names == [f"Mix {number}" for number in reversed(range(12))]
    # Without page_size: 20 per page, as before.
    assert len(client.get(PLAYLISTS).data["results"]) == 12
