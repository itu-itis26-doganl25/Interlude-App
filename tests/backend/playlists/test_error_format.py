"""WBS-1.6 error format on playlist endpoints, as documented in the app README."""

import pytest
from django.urls import reverse

from apps.playlists.models import Playlist

pytestmark = pytest.mark.django_db

PLAYLISTS = reverse("playlists:playlist-list")


def detail(playlist_id: int) -> str:
    return reverse("playlists:playlist-detail", args=[playlist_id])


def error_code(response) -> str:
    return response.data["error"]["code"]


def test_401_not_authenticated(api_client):
    response = api_client.get(PLAYLISTS)

    assert response.status_code == 401
    assert error_code(response) == "not_authenticated"


def test_400_validation_error_for_blank_name(client_for, owner):
    response = client_for(owner).post(PLAYLISTS, {"name": "  "}, format="json")

    assert response.status_code == 400
    assert error_code(response) == "validation_error"
    assert response.data["error"]["message"].startswith("name:")


def test_404_not_found_for_someone_elses_private_playlist(client_for, owner, other_user):
    playlist = Playlist.objects.create(owner=owner, name="Mine", is_displayed=False)

    response = client_for(other_user).get(detail(playlist.id))

    assert response.status_code == 404
    assert error_code(response) == "not_found"


def test_405_method_not_allowed_for_put(client_for, owner):
    playlist = Playlist.objects.create(owner=owner, name="Mine")

    response = client_for(owner).put(detail(playlist.id), {"name": "New"}, format="json")

    assert response.status_code == 405
    assert error_code(response) == "method_not_allowed"
