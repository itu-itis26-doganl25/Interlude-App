"""
Unit tests for the shared role permissions (WBS-3.1, FR-09).
Each permission is checked against every role, so the tests read like the role matrix.
"""

from types import SimpleNamespace

import pytest
from django.contrib.auth.models import AnonymousUser

from apps.accounts.models import Role, User
from apps.accounts.permissions import (
    IsMusician,
    IsOwnerOrAdmin,
    IsPlatformAdmin,
    ReadOnly,
)

PW = "Str0ng-pass!"

pytestmark = pytest.mark.django_db


def make_user(role, username=None):
    username = username or role
    return User.objects.create_user(username, f"{username}@example.com", PW, role=role)


def request_as(user, method="GET"):
    return SimpleNamespace(user=user, method=method)


ANY_VIEW = SimpleNamespace()


# --- role checks (has_permission) ---


@pytest.mark.parametrize(
    "role, expected",
    [(None, False), (Role.LISTENER, False), (Role.MUSICIAN, True), (Role.ADMIN, False)],
)
def test_is_musician(role, expected):
    user = AnonymousUser() if role is None else make_user(role)

    assert IsMusician().has_permission(request_as(user), ANY_VIEW) is expected


@pytest.mark.parametrize(
    "role, expected",
    [(None, False), (Role.LISTENER, False), (Role.MUSICIAN, False), (Role.ADMIN, True)],
)
def test_is_platform_admin(role, expected):
    user = AnonymousUser() if role is None else make_user(role)

    assert IsPlatformAdmin().has_permission(request_as(user), ANY_VIEW) is expected


@pytest.mark.parametrize("method, expected", [("GET", True), ("POST", False)])
def test_read_only(method, expected):
    user = make_user(Role.LISTENER)

    assert ReadOnly().has_permission(request_as(user, method), ANY_VIEW) is expected


# --- ownership checks (has_object_permission) ---


@pytest.mark.parametrize(
    "who, method, expected",
    [
        ("owner", "PATCH", True),
        ("other_musician", "PATCH", False),
        ("admin", "DELETE", True),
        ("listener", "GET", True),
        ("anonymous", "PATCH", False),
    ],
)
def test_is_owner_or_admin(who, method, expected):
    owner = make_user(Role.MUSICIAN, "mert")
    users = {
        "owner": owner,
        "other_musician": make_user(Role.MUSICIAN, "deniz"),
        "admin": make_user(Role.ADMIN, "ada"),
        "listener": make_user(Role.LISTENER, "elif"),
        "anonymous": AnonymousUser(),
    }
    song = SimpleNamespace(artist_id=owner.id)
    song_view = SimpleNamespace(owner_field="artist")

    allowed = IsOwnerOrAdmin().has_object_permission(
        request_as(users[who], method), song_view, song
    )

    assert allowed is expected


def test_is_owner_or_admin_defaults_to_owner_field():
    owner = make_user(Role.LISTENER, "elif")
    playlist = SimpleNamespace(owner_id=owner.id)

    assert IsOwnerOrAdmin().has_object_permission(request_as(owner, "PATCH"), ANY_VIEW, playlist)