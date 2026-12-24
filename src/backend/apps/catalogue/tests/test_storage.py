"""Picture URLs on Azure stay the same for a while, so browsers can cache them."""
from datetime import datetime, timedelta, timezone
from unittest import mock
from urllib.parse import parse_qs, urlparse

import pytest
from django.conf import settings as django_settings

from apps.catalogue import storage as storage_module
from apps.catalogue.storage import MediaAzureStorage

pytestmark = pytest.mark.filterwarnings(
    "ignore:datetime.datetime.utcnow:DeprecationWarning:storages.backends.azure_storage"
)

HOUR = 3600
START = 1_800_000_000 // HOUR * HOUR  # the start of an hour


@pytest.fixture
def storage():
    return MediaAzureStorage(
        account_name="devstoreaccount1",
        account_key="a2V5",
        azure_container="media",
        expiration_secs=HOUR,
    )


def url_at(storage, name, seconds, **kwargs):
    with mock.patch.object(storage_module.time, "time", return_value=START + seconds):
        return storage.url(name, **kwargs)


def expiry(url):
    value = parse_qs(urlparse(url).query)["se"][0]
    return datetime.strptime(value, "%Y-%m-%dT%H:%M:%SZ").replace(tzinfo=timezone.utc)


@pytest.mark.parametrize("name", ["covers/1/a.jpg", "covers/1/a.PNG", "avatars/1/a.webp"])
def test_picture_url_is_the_same_within_the_hour(storage, name):
    assert url_at(storage, name, 0) == url_at(storage, name, HOUR - 1)
    assert url_at(storage, name, 0) != url_at(storage, name, HOUR)


@pytest.mark.parametrize("seconds", [0, 1800, HOUR - 1])
def test_picture_url_is_valid_for_one_to_two_hours(storage, seconds):
    now = datetime.fromtimestamp(START + seconds, tz=timezone.utc)
    left = expiry(url_at(storage, "covers/1/a.jpg", seconds)) - now
    assert timedelta(hours=1) < left <= timedelta(hours=2)


def test_picture_url_tells_the_browser_to_cache_it(storage):
    query = parse_qs(urlparse(url_at(storage, "covers/1/a.jpg", 0)).query)
    assert query["rscc"] == ["private, max-age=3600"]
    assert query["sp"] == ["r"]


def test_audio_urls_keep_the_plain_expiry(storage):
    url = url_at(storage, "audio/1/a.mp3", 0, expire=60)
    assert "rscc" not in parse_qs(urlparse(url).query)
    left = expiry(url) - datetime.now(timezone.utc)
    assert left <= timedelta(seconds=60)


def test_demo_data_command_still_recognises_azure(settings):
    from apps.analytics.management.commands.seed_demo_genres import _media_in_azure

    path = f"{MediaAzureStorage.__module__}.{MediaAzureStorage.__qualname__}"
    settings.STORAGES = {**django_settings.STORAGES, "default": {"BACKEND": path}}
    assert _media_in_azure()
