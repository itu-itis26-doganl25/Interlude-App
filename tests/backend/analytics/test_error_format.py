"""WBS-1.6 error format on analytics endpoints, as documented in the app README."""

import pytest
from django.urls import reverse

pytestmark = pytest.mark.django_db

DASHBOARD = reverse("analytics:dashboard")


def error_code(response) -> str:
    return response.data["error"]["code"]


def test_401_not_authenticated(api_client):
    response = api_client.get(DASHBOARD)

    assert response.status_code == 401
    assert error_code(response) == "not_authenticated"


def test_403_permission_denied_for_listeners(api_client, listener):
    api_client.force_authenticate(listener)

    response = api_client.get(DASHBOARD)

    assert response.status_code == 403
    assert error_code(response) == "permission_denied"


def test_404_not_found_for_unknown_track(api_client, musician):
    api_client.force_authenticate(musician)

    response = api_client.get(reverse("analytics:song-stats", args=[999999]))

    assert response.status_code == 404
    assert error_code(response) == "not_found"


def test_400_validation_error_names_the_field(api_client, musician):
    api_client.force_authenticate(musician)

    response = api_client.get(DASHBOARD, {"interval": "year"})

    assert response.status_code == 400
    assert error_code(response) == "validation_error"
    assert response.data["error"]["message"].startswith("interval:")
