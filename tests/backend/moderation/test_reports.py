"""Reporting a song for a copyright violation (WBS-3.3, FR-52, UC-22)."""

import pytest
from django.urls import reverse
from rest_framework import status

from apps.moderation.models import CopyrightReport

pytestmark = pytest.mark.django_db

REASON = "This is my song; it was uploaded without my permission."


def report(api_client, user, song_id, description=REASON):
    api_client.force_authenticate(user)
    return api_client.post(
        reverse("moderation:report-list"),
        {"song": song_id, "description": description},
        format="json"
    )


def test_listener_reports_a_song(api_client, listener, musician, make_song):
    song = make_song(musician)

    response = report(api_client, listener, song.id)

    assert response.status_code == status.HTTP_201_CREATED
    assert response.data["status"] == "open"
    saved = CopyrightReport.objects.get()
    assert (saved.reporter, saved.song, saved.status) == (
        listener,
        song,
        CopyrightReport.Status.OPEN
        )


def test_report_needs_a_description(api_client, listener, musician, make_song):
    # UC-22 E1: empty field
    response = report(api_client, listener, make_song(musician).id, description="   ")

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert "description" in response.data["error"]["fields"]
    assert not CopyrightReport.objects.exists()


def test_unpublished_or_unknown_songs_cannot_be_reported(
        api_client, listener, musician, make_song
):
    draft = make_song(musician, published=False)

    for song_id in (draft.id, 999_999):
        response = report(api_client, listener, song_id)
        assert response.status_code == status.HTTP_400_BAD_REQUEST
        assert "song" in response.data["error"]["fields"]


def test_one_open_report_per_user_and_song(api_client, listener, musician, make_song):
    song = make_song(musician)
    report(api_client, listener, song.id)

    response = report(api_client, listener, song.id)

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert "song" in response.data["error"]["fields"]
    assert CopyrightReport.objects.count() == 1


def test_musicians_cannot_report_their_own_song(api_client, musician, make_song):
    response = report(api_client, musician, make_song(musician).id)

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert "song" in response.data["error"]["fields"]


def test_guests_cannot_report(api_client, musician, make_song):
    response = api_client.post(
        reverse("moderation:report-list"), 
        {"song": make_song(musician).id,
        "description": REASON},
        format="json"
    )

    assert response.status_code == status.HTTP_401_UNAUTHORIZED