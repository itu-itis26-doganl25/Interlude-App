"""Streaming API tests (WBS-8.1): stream URLs, refresh, batch lookup, errors."""
from datetime import timedelta
from unittest import mock
from urllib.parse import parse_qs, urlparse

import pytest
from azure.core.exceptions import ServiceRequestError
from django.core.files.storage import InMemoryStorage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.utils import timezone
from django.utils.dateparse import parse_datetime

from apps.catalogue.models import Song

pytestmark = [
    pytest.mark.django_db,
    # django-storages 1.14.6 calls datetime.utcnow(); the warning is the library's.
    pytest.mark.filterwarnings(
        "ignore:datetime.datetime.utcnow:DeprecationWarning:storages.backends.azure_storage"
    ),
]

SONGS = "/api/catalogue/songs/"
BATCH = "/api/stream-urls/"
LIFETIME = 600

AZURE_STORAGES = {
    "default": {
        "BACKEND": "storages.backends.azure_storage.AzureStorage",
        "OPTIONS": {
            "azure_container": "media",
            "account_name": "devstoreaccount1",
            "account_key": "a2V5",
            "expiration_secs": 3600,
        },
    },
    "staticfiles": {"BACKEND": "django.contrib.staticfiles.storage.StaticFilesStorage"},
}


@pytest.fixture(autouse=True)
def url_lifetime(settings):
    settings.MEDIA_URL_EXPIRY_SECONDS = LIFETIME


def make_song(artist, title="Song", **kwargs):
    kwargs.setdefault("is_published", True)
    kwargs.setdefault("rights_confirmed", kwargs["is_published"])
    audio = SimpleUploadedFile("t.mp3", b"\x00", content_type="audio/mpeg")
    return Song.objects.create(artist=artist, title=title, audio_file=audio, **kwargs)


def stream(client, song_id):
    return client.get(f"{SONGS}{song_id}/stream/")


def batch(client, song_ids):
    return client.post(BATCH, {"song_ids": song_ids}, format="json")


def error_code(response):
    return response.json()["error"]["code"]


@pytest.fixture
def azure(settings):
    """
    Switch to Azure Blob Storage after the songs are saved in memory. Signing
    a SAS URL needs no network; anything that would call Azure is mocked.
    """
    def switch(exists=True):
        settings.STORAGES = AZURE_STORAGES
        target = "storages.backends.azure_storage.AzureStorage.exists"
        if isinstance(exists, BaseException):
            return mock.patch(target, side_effect=exists)
        return mock.patch(target, return_value=exists)
    return switch


# --------------------------------------------------------------------------
# GET /api/catalogue/songs/{id}/stream/
# --------------------------------------------------------------------------
class TestStream:
    def test_returns_a_url_and_when_it_expires(self, api_client, listener, musician):
        song = make_song(musician, duration_seconds=245)
        api_client.force_authenticate(listener)
        before = timezone.now()

        response = stream(api_client, song.id)

        assert response.status_code == 200
        body = response.json()
        assert set(body) == {"song", "stream_url", "expires_at", "mime_type", "duration_seconds"}
        assert body["song"] == song.id
        assert body["stream_url"] == f"http://testserver/media/{song.audio_file.name}"
        assert body["mime_type"] == song.mime_type
        assert body["duration_seconds"] == 245
        expires_at = parse_datetime(body["expires_at"])
        assert before + timedelta(seconds=LIFETIME) <= expires_at
        assert expires_at <= timezone.now() + timedelta(seconds=LIFETIME)

    def test_is_never_cached(self, api_client, listener, musician):
        api_client.force_authenticate(listener)
        response = stream(api_client, make_song(musician).id)
        assert response["Cache-Control"] == "no-store"

    def test_asking_again_gives_a_fresh_url(self, api_client, listener, musician):
        """URL refresh: the player calls the same endpoint when a URL runs out."""
        song = make_song(musician)
        api_client.force_authenticate(listener)
        start = timezone.now()
        with mock.patch("apps.catalogue.streaming.timezone.now", return_value=start):
            first = stream(api_client, song.id).json()
        later = start + timedelta(minutes=9)
        with mock.patch("apps.catalogue.streaming.timezone.now", return_value=later):
            second = stream(api_client, song.id).json()
        assert parse_datetime(second["expires_at"]) - parse_datetime(first["expires_at"]) \
            == timedelta(minutes=9)

    def test_login_is_required(self, api_client, musician):
        response = stream(api_client, make_song(musician).id)
        assert response.status_code == 401
        assert error_code(response) == "not_authenticated"

    def test_owner_can_stream_their_draft(self, api_client, musician):
        draft = make_song(musician, is_published=False)
        api_client.force_authenticate(musician)
        assert stream(api_client, draft.id).status_code == 200

    def test_someone_elses_draft_is_not_found(self, api_client, listener, other_musician, musician):
        draft = make_song(musician, is_published=False)
        for user in (listener, other_musician):
            api_client.force_authenticate(user)
            assert stream(api_client, draft.id).status_code == 404

    def test_admin_can_stream_any_draft(self, api_client, platform_admin, musician):
        draft = make_song(musician, is_published=False)
        api_client.force_authenticate(platform_admin)
        assert stream(api_client, draft.id).status_code == 200

    def test_missing_song_is_not_found(self, api_client, listener):
        api_client.force_authenticate(listener)
        response = stream(api_client, 999999)
        assert response.status_code == 404
        assert error_code(response) == "not_found"

    def test_missing_audio_file_is_a_clear_404(self, api_client, listener, musician):
        song = make_song(musician)
        song.audio_file.storage.delete(song.audio_file.name)
        api_client.force_authenticate(listener)

        response = stream(api_client, song.id)

        assert response.status_code == 404
        assert error_code(response) == "audio_unavailable"
        assert "not available" in response.json()["error"]["message"]

    def test_song_without_audio_is_a_clear_404(self, api_client, listener, musician):
        song = make_song(musician)
        Song.objects.filter(pk=song.pk).update(audio_file="")
        api_client.force_authenticate(listener)
        response = stream(api_client, song.id)
        assert response.status_code == 404
        assert error_code(response) == "audio_unavailable"

    def test_unreachable_storage_is_503_not_500(self, api_client, listener, musician):
        song = make_song(musician)
        api_client.force_authenticate(listener)
        with mock.patch.object(InMemoryStorage, "exists", side_effect=OSError("down")):
            response = stream(api_client, song.id)
        assert response.status_code == 503
        assert error_code(response) == "storage_unavailable"

    def test_only_get_is_allowed(self, api_client, listener, musician):
        api_client.force_authenticate(listener)
        assert api_client.post(f"{SONGS}{make_song(musician).id}/stream/").status_code == 405


class TestStreamFromAzure:
    def test_returns_a_read_only_sas_url_that_expires_with_expires_at(
        self, api_client, listener, musician, azure
    ):
        song = make_song(musician)
        api_client.force_authenticate(listener)
        with azure():
            response = stream(api_client, song.id)

        assert response.status_code == 200
        body = response.json()
        url = urlparse(body["stream_url"])
        query = parse_qs(url.query)
        # A plain blob URL: Blob Storage serves range requests, so the player can seek.
        assert url.scheme == "https"
        assert url.netloc == "devstoreaccount1.blob.core.windows.net"
        assert url.path == f"/media/{song.audio_file.name}"
        assert query["sp"] == ["r"]  # read only
        assert "sig" in query
        # The SAS expiry uses MEDIA_URL_EXPIRY_SECONDS, not the storage default,
        # and expires_at is never later than it.
        sas_expiry = parse_datetime(query["se"][0])
        expires_at = parse_datetime(body["expires_at"])
        gap = sas_expiry - expires_at.replace(microsecond=0)
        assert timedelta(0) <= gap <= timedelta(seconds=5)
        assert expires_at - timezone.now() <= timedelta(seconds=LIFETIME)

    def test_never_exposes_the_storage_key(self, api_client, listener, musician, azure):
        song = make_song(musician)
        api_client.force_authenticate(listener)
        with azure():
            body = stream(api_client, song.id).content.decode()
        assert "a2V5" not in body
        assert "AccountKey" not in body

    def test_missing_blob_is_a_clear_404(self, api_client, listener, musician, azure):
        song = make_song(musician)
        api_client.force_authenticate(listener)
        with azure(exists=False):
            response = stream(api_client, song.id)
        assert response.status_code == 404
        assert error_code(response) == "audio_unavailable"

    def test_azure_outage_is_503(self, api_client, listener, musician, azure):
        song = make_song(musician)
        api_client.force_authenticate(listener)
        with azure(exists=ServiceRequestError("connection refused")):
            response = stream(api_client, song.id)
        assert response.status_code == 503
        assert error_code(response) == "storage_unavailable"


# --------------------------------------------------------------------------
# POST /api/stream-urls/
# --------------------------------------------------------------------------
class TestBatch:
    def test_returns_urls_and_song_details_in_queue_order(self, api_client, listener, musician):
        a = make_song(musician, "A", duration_seconds=100)
        b = make_song(musician, "B", duration_seconds=200)
        c = make_song(musician, "C")
        api_client.force_authenticate(listener)

        response = batch(api_client, [c.id, a.id, b.id])

        assert response.status_code == 200
        body = response.json()
        assert [item["song"]["id"] for item in body["results"]] == [c.id, a.id, b.id]
        assert body["unavailable"] == []
        first = body["results"][1]
        assert first["song"] == {
            "id": a.id, "title": "A", "artist": {"id": musician.id, "username": musician.username},
            "duration_seconds": 100, "cover": None,
        }
        assert first["stream_url"] == f"http://testserver/media/{a.audio_file.name}"
        assert parse_datetime(first["expires_at"]) > timezone.now()
        assert response["Cache-Control"] == "no-store"

    def test_lists_songs_that_cannot_be_played(
        self, api_client, listener, musician, other_musician
    ):
        published = make_song(musician, "Published")
        someone_elses_draft = make_song(musician, "Draft", is_published=False)
        own_draft = make_song(other_musician, "Mine", is_published=False)
        api_client.force_authenticate(other_musician)

        asked = [published.id, someone_elses_draft.id, 999999, own_draft.id]
        body = batch(api_client, asked).json()

        assert [item["song"]["id"] for item in body["results"]] == [published.id, own_draft.id]
        assert body["unavailable"] == [someone_elses_draft.id, 999999]

    def test_returns_a_song_asked_for_twice_once(self, api_client, listener, musician):
        song = make_song(musician)
        api_client.force_authenticate(listener)
        body = batch(api_client, [song.id, song.id]).json()
        assert len(body["results"]) == 1

    def test_accepts_up_to_50_songs(self, api_client, listener, musician):
        ids = [make_song(musician, f"S{n}").id for n in range(50)]
        api_client.force_authenticate(listener)
        response = batch(api_client, ids)
        assert response.status_code == 200
        assert len(response.json()["results"]) == 50

    def test_rejects_more_than_50(self, api_client, listener):
        api_client.force_authenticate(listener)
        response = batch(api_client, list(range(1, 52)))
        assert response.status_code == 400
        assert error_code(response) == "validation_error"
        assert "song_ids" in response.json()["error"]["message"]

    @pytest.mark.parametrize("payload", [
        {"song_ids": []},
        {"song_ids": [0]},
        {"song_ids": [-3]},
        {"song_ids": ["abc"]},
        {"song_ids": 5},
        {},
    ])
    def test_rejects_bad_input(self, api_client, listener, payload):
        api_client.force_authenticate(listener)
        response = api_client.post(BATCH, payload, format="json")
        assert response.status_code == 400
        assert error_code(response) == "validation_error"

    def test_login_is_required(self, api_client, musician):
        response = batch(api_client, [make_song(musician).id])
        assert response.status_code == 401

    def test_only_post_is_allowed(self, api_client, listener):
        api_client.force_authenticate(listener)
        assert api_client.get(BATCH).status_code == 405

    def test_uses_a_fixed_number_of_queries(
        self, api_client, listener, musician, django_assert_max_num_queries
    ):
        ids = [make_song(musician, f"S{n}").id for n in range(30)]
        api_client.force_authenticate(listener)
        with django_assert_max_num_queries(3):
            assert batch(api_client, ids).status_code == 200

    def test_signs_azure_urls_without_calling_azure_per_song(
        self, api_client, listener, musician, azure
    ):
        songs = [make_song(musician, f"S{n}") for n in range(3)]
        api_client.force_authenticate(listener)
        # exists() would need one Azure round trip per song; the batch doesn't call it.
        with azure(exists=AssertionError("batch must not check files one by one")):
            response = batch(api_client, [song.id for song in songs])
        assert response.status_code == 200
        for item in response.json()["results"]:
            query = parse_qs(urlparse(item["stream_url"]).query)
            assert query["sp"] == ["r"] and "sig" in query

    def test_storage_failure_is_503(self, api_client, listener, musician):
        song = make_song(musician)
        api_client.force_authenticate(listener)
        with mock.patch.object(InMemoryStorage, "url", side_effect=OSError("down")):
            response = batch(api_client, [song.id])
        assert response.status_code == 503
        assert error_code(response) == "storage_unavailable"
