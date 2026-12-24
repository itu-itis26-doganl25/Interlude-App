"""Shared fixtures for room playback tests."""

import pytest
from apps.accounts.models import User


@pytest.fixture(autouse=True)
def test_settings(settings):
    settings.SECURE_SSL_REDIRECT = False
    settings.STORAGES = {
        **settings.STORAGES,
        "default": {
            "BACKEND": "django.core.files.storage.InMemoryStorage"
        },
    }


def _user(username, role=User.Role.LISTENER):
    return User.objects.create_user(
        username=username,
        email=f"{username}@example.com",
        password="pw-123456!",
        role=role,
    )


@pytest.fixture
def listener(db):
    return _user("listener1")


@pytest.fixture
def musician(db):
    return _user("artist1", User.Role.MUSICIAN)
