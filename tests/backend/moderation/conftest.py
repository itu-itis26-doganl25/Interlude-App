"""
Fixtures for copyright report tests (WBS-3.3). Shared fixtures in src/backend/conftest.py
do not reach tests/backend/, so they are declared here (same as profiles/).
"""

import pytest
from django.core.files.uploadedfile import SimpleUploadedFile
from rest_framework.test import APIClient

from apps.accounts.models import User
from apps.catalogue.models import Song
from apps.moderation.models import CopyrightReport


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
def listener(db):
    return _user("listener1")


@pytest.fixture
def musician(db):
    return _user("artist1", User.Role.MUSICIAN)


@pytest.fixture
def admin_user(db):
    return _user("admin1", User.Role.ADMIN)


@pytest.fixture
def api_client():
    return APIClient()


@pytest.fixture
def make_song():
    def _make(artist, title="Track", published=True):
        return Song.objects.create(
            title=title,
            artist=artist,
            audio_file=SimpleUploadedFile("t.mp3", b"\x00" * 16, content_type="audio/mpeg"),
            rights_confirmed=published,
            is_published=published,
        )

    return _make


@pytest.fixture
def other_listener(db):
    return _user("listener2")


@pytest.fixture
def make_report():
    def _make(reporter, song, status=CopyrightReport.Status.OPEN):
        return CopyrightReport.objects.create(
            reporter=reporter, song=song, description="Uploaded without permission.", status=status
        )

    return _make