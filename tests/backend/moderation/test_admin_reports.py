"""Admins review copyright reports and reject the unfounded ones (WBS-3.3, FR-11, UC-22)."""

import pytest
from django.urls import reverse
from rest_framework import status

from apps.moderation.models import CopyrightReport

pytestmark = pytest.mark.django_db

LIST = "moderation:report-list"


def reject_url(report):
    return reverse("moderation:report-reject", kwargs={"pk": report.pk})


# --- listing (UC-22 step 2) ---


def test_admin_lists_reports_newest_first(
    api_client, admin_user, listener, other_listener, musician, make_song, make_report
):
    song = make_song(musician, title="Blue Hour")
    older = make_report(listener, song)
    newer = make_report(other_listener, song)
    api_client.force_authenticate(admin_user)

    response = api_client.get(reverse(LIST))

    assert response.status_code == status.HTTP_200_OK
    assert [r["id"] for r in response.data["results"]] == [newer.id, older.id]
    first = response.data["results"][0]
    assert first["song"]["title"] == "Blue Hour"
    assert first["song"]["artist"]["username"] == "artist1"
    assert first["reporter"]["username"] == "listener2"
    assert first["status"] == "open"


def test_admin_filters_reports_by_status(
    api_client, admin_user, listener, musician, make_song, make_report
):
    open_report = make_report(listener, make_song(musician, title="A"))
    make_report(listener, make_song(musician, title="B"), status=CopyrightReport.Status.REJECTED)
    api_client.force_authenticate(admin_user)

    response = api_client.get(reverse(LIST), {"status": "open"})

    assert [r["id"] for r in response.data["results"]] == [open_report.id]


def test_unknown_status_filter_is_rejected(api_client, admin_user):
    api_client.force_authenticate(admin_user)

    response = api_client.get(reverse(LIST), {"status": "maybe"})

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert "status" in response.data["error"]["fields"]


def test_only_admins_can_see_reports(api_client, listener, musician, make_song, make_report):
    report = make_report(listener, make_song(musician))

    assert api_client.get(reverse(LIST)).status_code == status.HTTP_401_UNAUTHORIZED
    api_client.force_authenticate(listener)
    assert api_client.get(reverse(LIST)).status_code == status.HTTP_403_FORBIDDEN
    detail = reverse("moderation:report-detail", kwargs={"pk": report.pk})
    assert api_client.get(detail).status_code == status.HTTP_403_FORBIDDEN


# --- rejecting (UC-22 A1) ---


def test_admin_rejects_a_report(api_client, admin_user, listener, musician, make_song, make_report):
    song = make_song(musician)
    report = make_report(listener, song)
    api_client.force_authenticate(admin_user)

    response = api_client.post(reject_url(report))

    assert response.status_code == status.HTTP_200_OK
    assert response.data["status"] == "rejected"
    report.refresh_from_db()
    assert report.status == CopyrightReport.Status.REJECTED
    assert report.handled_by == admin_user
    assert report.handled_at is not None
    song.refresh_from_db()
    musician.refresh_from_db()
    assert song.is_published  # nothing else changes
    assert musician.is_active


def test_a_handled_report_cannot_be_handled_again(
    api_client, admin_user, listener, musician, make_song, make_report
):
    report = make_report(listener, make_song(musician), status=CopyrightReport.Status.REJECTED)
    api_client.force_authenticate(admin_user)

    response = api_client.post(reject_url(report))

    assert response.status_code == status.HTTP_409_CONFLICT
    assert response.data["error"]["code"] == "report_already_handled"


def test_only_admins_can_reject(api_client, listener, musician, make_song, make_report):
    report = make_report(listener, make_song(musician))
    api_client.force_authenticate(listener)

    assert api_client.post(reject_url(report)).status_code == status.HTTP_403_FORBIDDEN
    report.refresh_from_db()
    assert report.status == CopyrightReport.Status.OPEN