"""
Fixtures for profile tests. The shared fixtures in src/backend/conftest.py do
not reach tests/backend/, so they are declared here (same as analytics/).
"""
from io import BytesIO

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from PIL import Image
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.analytics.models import ListeningEvent
from apps.catalogue.models import Album, Song


def _real_png() -> bytes:
    """A real 8x8 PNG; the avatar validator opens the file, so fake bytes are rejected."""
    buffer = BytesIO()
    Image.new("RGB", (8, 8), "purple").save(buffer, format="PNG")
    return buffer.getvalue()


PNG = _real_png()


@pytest.fixture(autouse=True)
def test_settings(settings):
    """No HTTPS redirect, no real disk or Azure storage."""
    settings.SECURE_SSL_REDIRECT = False
    settings.STORAGES = {
        **settings.STORAGES,
        "default": {"BACKEND": "django.core.files.storage.InMemoryStorage"},
    }


def _user(username, role=User.Role.LISTENER):
    return User.objects.create_user(
        username=username, email=f"{username}@example.com", password="pw-123456!", role=role
    )


@pytest.fixture
def musician(db):
    return _user("artist1", User.Role.MUSICIAN)


@pytest.fixture
def listener(db):
    return _user("listener1")


@pytest.fixture
def other_listener(db):
    return _user("listener2")


@pytest.fixture
def third_listener(db):
    return _user("listener3")


@pytest.fixture
def other_musician(db):
    return _user("artist2", User.Role.MUSICIAN)


@pytest.fixture
def follow():
    """`follow(a, b)`: a follows b. Imported lazily so the other profile tests still collect."""

    def _follow(follower, followee):
        from apps.profiles.models import Follow

        return Follow.objects.create(follower=follower, followee=followee)

    return _follow


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def make_song():
    def _make(artist, title="Track", published=True, album=None):
        return Song.objects.create(
            title=title,
            artist=artist,
            album=album,
            audio_file=SimpleUploadedFile("t.mp3", b"\x00" * 16, content_type="audio/mpeg"),
            rights_confirmed=published,
            is_published=published,
        )

    return _make


@pytest.fixture
def make_album():
    def _make(artist, title="Album", release_date=None):
        return Album.objects.create(title=title, artist=artist, release_date=release_date)

    return _make


@pytest.fixture
def play():
    """Record one counted play (a complete event) of `song` by `user`."""

    def _play(song, user):
        return ListeningEvent.objects.create(
            song=song, user=user, event_type=ListeningEvent.EventType.COMPLETE, position_seconds=10
        )

    return _play


@pytest.fixture
def png_file():
    def _make(name="me.png", content=PNG):
        return SimpleUploadedFile(name, content, content_type="image/png")

    return _make
