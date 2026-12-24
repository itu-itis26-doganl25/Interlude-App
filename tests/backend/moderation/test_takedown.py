"""Admins take down copyright-violating content (WBS-3.3, FR-11, UC-22 steps 3-4, E2)."""

import pytest
from django.urls import reverse
from rest_framework import status

from apps.catalogue.models import Album, Song
from apps.moderation.models import CopyrightReport
from apps.rooms.models import Room

pytestmark = pytest.mark.django_db


def remove_url(report):
    return reverse("moderation:report-remove", kwargs={"pk": report.pk})


@pytest.fixture
def reported(listener, musician, make_song, make_report):
    """A published song by `musician`, reported by `listener`."""
    return make_report(listener, make_song(musician, title="Stolen Tune"))


@pytest.fixture
def take_down(api_client, admin_user):
    """Removes the content as an admin, then signs the client out."""

    def _take_down(report):
        api_client.force_authenticate(admin_user)
        response = api_client.post(remove_url(report))
        api_client.force_authenticate(None)
        return response

    return _take_down


def test_admin_removes_the_song_and_closes_the_report(admin_user, reported, take_down):
    response = take_down(reported)

    assert response.status_code == status.HTTP_200_OK
    assert response.data["status"] == "removed"
    reported.refresh_from_db()
    assert reported.status == CopyrightReport.Status.REMOVED
    assert reported.handled_by == admin_user
    assert reported.handled_at is not None
    reported.song.refresh_from_db()
    assert not reported.song.is_published


def test_all_the_uploaders_songs_leave_the_catalogue(
    listener, musician, make_song, reported, take_down
):
    other_song = make_song(musician, title="Other Tune")

    take_down(reported)

    other_song.refresh_from_db()
    assert not other_song.is_published
    assert not Song.objects.visible_to(listener).filter(artist=musician).exists()


def test_the_uploader_is_deactivated_for_good(musician, reported, take_down):
    take_down(reported)

    musician.refresh_from_db()
    assert not musician.is_active
    assert musician.copyright_banned_at is not None


def test_the_uploader_can_no_longer_log_in(api_client, reported, take_down):
    # UC-22 E2
    take_down(reported)

    response = api_client.post(
        reverse("auth:login"), {"username": "artist1", "password": "pw-123456!"}, format="json"
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST


def test_the_stream_url_is_refused(api_client, listener, reported, take_down):
    take_down(reported)
    api_client.force_authenticate(listener)

    response = api_client.post(
        reverse("stream-urls"), {"song_ids": [reported.song.id]}, format="json"
    )

    assert response.status_code == status.HTTP_200_OK
    assert response.data["unavailable"] == [reported.song.id]


def test_rooms_stop_playing_the_uploaders_songs(listener, reported, take_down):
    room = Room.objects.create(name="Friday", host=listener, current_song=reported.song)

    take_down(reported)

    room.refresh_from_db()
    assert room.current_song is None


def test_other_open_reports_on_the_uploaders_songs_are_closed(
    other_listener, musician, make_song, make_report, reported, take_down
):
    same_song = make_report(other_listener, reported.song)
    other_song = make_report(other_listener, make_song(musician, title="Other Tune"))

    take_down(reported)

    for report in (same_song, other_song):
        report.refresh_from_db()
        assert report.status == CopyrightReport.Status.REMOVED


def test_a_handled_report_cannot_be_removed(listener, musician, make_song, make_report, take_down):
    report = make_report(listener, make_song(musician), status=CopyrightReport.Status.REJECTED)

    response = take_down(report)

    assert response.status_code == status.HTTP_409_CONFLICT
    assert response.data["error"]["code"] == "report_already_handled"


def test_only_admins_can_remove(api_client, listener, reported):
    api_client.force_authenticate(listener)

    assert api_client.post(remove_url(reported)).status_code == status.HTTP_403_FORBIDDEN
    reported.song.refresh_from_db()
    assert reported.song.is_published


def test_albums_of_a_banned_musician_disappear_everywhere(
    api_client, listener, musician, make_song, make_report, take_down
):
    album = Album.objects.create(title="Stolen Album", artist=musician)
    song = make_song(musician, title="Stolen Tune")
    song.album = album
    song.save()
    album_url = f"/api/catalogue/albums/{album.id}/"
    api_client.force_authenticate(listener)
    assert api_client.get(album_url).status_code == 200
    assert api_client.post(f"/api/library/albums/{album.id}/").status_code == 201

    take_down(make_report(listener, song))

    api_client.force_authenticate(listener)
    assert api_client.get(album_url).status_code == 404
    assert api_client.get("/api/catalogue/albums/").data["count"] == 0
    assert api_client.get("/api/catalogue/albums/", {"artist": musician.id}).data["count"] == 0
    assert api_client.get("/api/search/", {"q": "stolen"}).data["albums"]["count"] == 0
    assert api_client.get("/api/library/").data["saved_albums"]["count"] == 0
    assert api_client.get("/api/analytics/browse/").data["new_albums"] == []
    assert api_client.get(f"/api/profiles/{musician.id}/").status_code == 404
