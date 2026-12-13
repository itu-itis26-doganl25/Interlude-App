"""
Admin user management API (WBS-3.1): FR-09, FR-10, UC-04.
"""

import pytest
from django.contrib import admin
from django.db import IntegrityError, transaction
from django.test import RequestFactory
from django.urls import reverse
from django.utils import timezone
from rest_framework import status
from rest_framework.test import APIClient

from apps.accounts.admin import InterludeUserAdmin
from apps.accounts.models import Role, User

PW = "Str0ng-pass!"

pytestmark = pytest.mark.django_db


def make_user(username, role=Role.LISTENER):
    return User.objects.create_user(username, f"{username}@example.com", PW, role=role)


def client_for(user):
    api = APIClient()
    if user is not None:
        api.force_authenticate(user)
    return api


def logged_in_client(username):
    api = APIClient()
    api.login(username=username, password=PW)  # a real session, like the browser
    return api


def users_url():
    return reverse("auth:user-list")


def user_url(user):
    return reverse("auth:user-detail", args=[user.pk])


@pytest.fixture
def admin_user():
    return make_user("ada", Role.ADMIN)


@pytest.fixture
def elif_user():
    return make_user("elif")


# --- who may use the API (FR-09) ---


@pytest.mark.parametrize(
    "role, expected",
    [
        (None, status.HTTP_401_UNAUTHORIZED),
        (Role.LISTENER, status.HTTP_403_FORBIDDEN),
        (Role.MUSICIAN, status.HTTP_403_FORBIDDEN),
        (Role.ADMIN, status.HTTP_200_OK),
    ],
)
def test_only_admins_can_list_users(role, expected):
    user = None if role is None else make_user(f"user-{role}", role)

    assert client_for(user).get(users_url()).status_code == expected


def test_user_list_shows_role_and_status(admin_user, elif_user):
    response = client_for(admin_user).get(users_url())

    row = next(u for u in response.data["results"] if u["username"] == "elif")
    assert row["role"] == Role.LISTENER
    assert row["is_active"] is True
    assert "password" not in row


# --- changing roles (FR-10) ---


def test_new_role_applies_on_next_request(admin_user, elif_user):
    elif_client = logged_in_client("elif")
    assert elif_client.get(users_url()).status_code == status.HTTP_403_FORBIDDEN

    response = client_for(admin_user).patch(
        user_url(elif_user), {"role": Role.ADMIN}, format="json"
    )

    assert response.status_code == status.HTTP_200_OK
    assert elif_client.get(users_url()).status_code == status.HTTP_200_OK  # same session, new role


def test_unknown_role_is_rejected(admin_user, elif_user):
    response = client_for(admin_user).patch(
        user_url(elif_user), {"role": "superstar"}, format="json"
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert response.data["error"]["code"] == "validation_error"
    assert "role" + ":" in response.data["error"]["message"]


def test_admin_cannot_change_username_or_email(admin_user, elif_user):
    client_for(admin_user).patch(
        user_url(elif_user), {"username": "hacked", "email": "x@example.com"}, format="json"
    )

    elif_user.refresh_from_db()
    assert elif_user.username == "elif"
    assert elif_user.email == "elif@example.com"


def test_put_is_not_allowed(admin_user, elif_user):
    response = client_for(admin_user).put(
        user_url(elif_user), {"role": Role.MUSICIAN}, format="json"
    )

    assert response.status_code == status.HTTP_405_METHOD_NOT_ALLOWED


# --- admins cannot lock themselves out (UC-04 E1) ---


@pytest.mark.parametrize("change", [{"role": Role.LISTENER}, {"is_active": False}])
def test_admin_cannot_demote_or_deactivate_themselves(admin_user, change):
    response = client_for(admin_user).patch(user_url(admin_user), change, format="json")

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    admin_user.refresh_from_db()
    assert admin_user.role == Role.ADMIN
    assert admin_user.is_active


# --- deactivation (FR-10) ---


def test_deactivated_user_loses_session_access(admin_user, elif_user):
    elif_client = logged_in_client("elif")
    assert elif_client.get(reverse("auth:me")).status_code == status.HTTP_200_OK

    client_for(admin_user).patch(user_url(elif_user), {"is_active": False}, format="json")

    assert elif_client.get(reverse("auth:me")).status_code == status.HTTP_401_UNAUTHORIZED


def test_deactivated_user_loses_token_access(admin_user, elif_user):
    mobile = APIClient()
    tokens = mobile.post(
        reverse("auth:token"), {"username": "elif", "password": PW}, format="json"
    ).data
    mobile.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")

    client_for(admin_user).patch(user_url(elif_user), {"is_active": False}, format="json")

    assert mobile.get(reverse("auth:me")).status_code == status.HTTP_401_UNAUTHORIZED
    refreshed = mobile.post(
        reverse("auth:token-refresh"), {"refresh": tokens["refresh"]}, format="json"
    )
    assert refreshed.status_code == status.HTTP_401_UNAUTHORIZED


def test_reactivated_user_can_log_in_again(admin_user, elif_user):
    admin = client_for(admin_user)
    admin.patch(user_url(elif_user), {"is_active": False}, format="json")
    admin.patch(user_url(elif_user), {"is_active": True}, format="json")

    response = APIClient().post(
        reverse("auth:login"), {"username": "elif", "password": PW}, format="json"
    )

    assert response.status_code == status.HTTP_200_OK


# --- copyright bans (WBS-3.3, FR-11, UC-22 E2) ---


@pytest.fixture
def banned_user():
    """An account closed by a copyright takedown, set up the way take_down() does it."""
    user = make_user("thief", Role.MUSICIAN)
    User.objects.filter(pk=user.pk).update(is_active=False, copyright_banned_at=timezone.now())
    user.refresh_from_db()
    return user


def test_admin_cannot_reactivate_a_copyright_banned_account(admin_user, banned_user):
    response = client_for(admin_user).patch(
        user_url(banned_user), {"is_active": True}, format="json"
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert "is_active" in response.data["error"]["fields"]
    banned_user.refresh_from_db()
    assert not banned_user.is_active


def test_admins_can_see_copyright_bans(admin_user, banned_user, elif_user):
    admin_client = client_for(admin_user)

    assert admin_client.get(user_url(banned_user)).data["copyright_banned_at"] is not None
    assert admin_client.get(user_url(elif_user)).data["copyright_banned_at"] is None


def test_django_admin_locks_is_active_for_banned_accounts(admin_user, banned_user, elif_user):
    model_admin = InterludeUserAdmin(User, admin.site)
    request = RequestFactory().get("/admin/")
    request.user = admin_user

    assert "is_active" in model_admin.get_readonly_fields(request, banned_user)
    assert "is_active" not in model_admin.get_readonly_fields(request, elif_user)


def test_the_database_never_stores_a_banned_account_as_active(banned_user):
    banned_user.is_active = True

    with pytest.raises(IntegrityError), transaction.atomic():
        banned_user.save()