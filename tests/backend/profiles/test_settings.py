"""The settings endpoint GET/PATCH /api/me/privacy/ (WBS-4.6, FR-62) and "Show Recently played"."""

import pytest
from django.urls import reverse
from rest_framework import status

pytestmark = pytest.mark.django_db

SETTINGS = "/api/me/privacy/"
DEFAULTS = {
    "show_listening_now": True,
    "show_recently_played": True,
    "autoplay": True,
    "data_saver": False,
}


def test_defaults(api_client, listener):
    api_client.force_authenticate(listener)

    assert api_client.get(SETTINGS).data == DEFAULTS


def test_change_only_some_settings(api_client, listener):
    api_client.force_authenticate(listener)

    response = api_client.patch(SETTINGS, {"autoplay": False, "data_saver": True}, format="json")

    assert response.status_code == status.HTTP_200_OK
    assert response.data == {**DEFAULTS, "autoplay": False, "data_saver": True}
    listener.refresh_from_db()
    assert (listener.autoplay, listener.data_saver, listener.show_recently_played) == (False, True, True)


@pytest.mark.parametrize("field", ["show_recently_played", "autoplay", "data_saver"])
def test_settings_must_be_true_or_false(api_client, listener, field):
    api_client.force_authenticate(listener)

    assert api_client.patch(SETTINGS, {field: "maybe"}, format="json").status_code == 400


def test_hidden_recently_played_is_empty_for_others(api_client, listener, musician, make_song, play):
    play(make_song(musician, "Secret"), listener)
    listener.show_recently_played = False
    listener.save(update_fields=["show_recently_played"])
    api_client.force_authenticate(musician)

    data = api_client.get(reverse("profiles:detail", args=[listener.pk])).data

    assert data["recently_played"] == []


def test_you_still_see_your_own_recently_played(api_client, listener, musician, make_song, play):
    play(make_song(musician, "Secret"), listener)
    listener.show_recently_played = False
    listener.save(update_fields=["show_recently_played"])
    api_client.force_authenticate(listener)

    data = api_client.get(reverse("profiles:me")).data

    assert [song["title"] for song in data["recently_played"]] == ["Secret"]