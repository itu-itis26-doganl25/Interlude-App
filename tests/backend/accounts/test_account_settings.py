"""
Changing the password and the e-mail address from Settings (FR-62).
A password change signs every other device out and keeps the current one signed in.
"""

import pytest
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient

from apps.accounts.models import User

PW = "Str0ng-pass!"
NEW_PW = "An0ther-pass!"

pytestmark = pytest.mark.django_db


@pytest.fixture
def elif_user():
    return User.objects.create_user("elif", "elif@example.com", PW)


def web_login(user, password=PW):
    """A browser: signs in with a session cookie."""
    client = APIClient()
    response = client.post(
        reverse("auth:login"), {"username": user.username, "password": password}, format="json"
    )
    assert response.status_code == status.HTTP_200_OK
    return client


def app_login(user, password=PW):
    """The mobile app: gets a token pair and sends the access token."""
    client = APIClient()
    tokens = client.post(
        reverse("auth:token"), {"username": user.username, "password": password}, format="json"
    ).data
    client.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")
    return client, tokens["refresh"]


def refresh_works(refresh):
    response = APIClient().post(reverse("auth:token-refresh"), {"refresh": refresh}, format="json")
    return response.status_code == status.HTTP_200_OK


def change_password(client, current=PW, new=NEW_PW):
    return client.post(
        reverse("auth:password"), {"current_password": current, "new_password": new}, format="json"
    )


def change_email(client, email, password=PW):
    return client.post(reverse("auth:email"), {"email": email, "password": password}, format="json")


def field_errors(response):
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert response.data["error"]["code"] == "validation_error"
    return response.data["error"]["fields"]


# --- changing the password ---


def test_change_password_on_the_web(elif_user):
    browser = web_login(elif_user)

    response = change_password(browser)

    assert response.status_code == status.HTTP_204_NO_CONTENT
    elif_user.refresh_from_db()
    assert elif_user.check_password(NEW_PW)
    assert browser.get(reverse("auth:me")).status_code == status.HTTP_200_OK  # still signed in


def test_only_the_new_password_logs_in(elif_user):
    change_password(web_login(elif_user))

    old = APIClient().post(reverse("auth:login"), {"username": "elif", "password": PW}, format="json")
    assert old.status_code != status.HTTP_200_OK
    web_login(elif_user, password=NEW_PW)


def test_other_browsers_are_signed_out(elif_user):
    laptop, other_browser = web_login(elif_user), web_login(elif_user)

    change_password(laptop)

    assert laptop.get(reverse("auth:me")).status_code == status.HTTP_200_OK
    assert other_browser.get(reverse("auth:me")).status_code == status.HTTP_401_UNAUTHORIZED


def test_the_app_gets_new_tokens_and_other_devices_are_signed_out(elif_user):
    phone, phone_refresh = app_login(elif_user)
    _, tablet_refresh = app_login(elif_user)

    response = change_password(phone)

    assert response.status_code == status.HTTP_200_OK
    assert set(response.data) == {"access", "refresh"}
    assert not refresh_works(phone_refresh)
    assert not refresh_works(tablet_refresh)
    assert refresh_works(response.data["refresh"])


def test_changing_it_on_the_web_signs_the_app_out(elif_user):
    _, refresh = app_login(elif_user)

    change_password(web_login(elif_user))

    assert not refresh_works(refresh)


def test_wrong_current_password(elif_user):
    response = change_password(web_login(elif_user), current="wrong-pass!")

    assert "current_password" in field_errors(response)
    elif_user.refresh_from_db()
    assert elif_user.check_password(PW)


@pytest.mark.parametrize("new", ["short", "12345678", PW])  # too short, too common, unchanged
def test_new_password_must_be_strong_and_new(elif_user, new):
    response = change_password(web_login(elif_user), new=new)

    assert "new_password" in field_errors(response)


def test_settings_need_login():
    assert change_password(APIClient()).status_code == status.HTTP_401_UNAUTHORIZED
    assert change_email(APIClient(), "new@example.com").status_code == status.HTTP_401_UNAUTHORIZED


# --- changing the e-mail address ---


def test_change_email(elif_user):
    response = change_email(web_login(elif_user), "  Elif.New@Example.COM ")

    assert response.status_code == status.HTTP_200_OK
    assert response.data["email"] == "elif.new@example.com"
    elif_user.refresh_from_db()
    assert elif_user.email == "elif.new@example.com"


def test_log_in_with_the_new_email(elif_user):
    change_email(web_login(elif_user), "elif.new@example.com")

    response = APIClient().post(
        reverse("auth:login"), {"username": "elif.new@example.com", "password": PW}, format="json"
    )
    assert response.status_code == status.HTTP_200_OK


def test_email_change_needs_the_password(elif_user):
    response = change_email(web_login(elif_user), "elif.new@example.com", password="wrong-pass!")

    assert "password" in field_errors(response)
    elif_user.refresh_from_db()
    assert elif_user.email == "elif@example.com"


@pytest.mark.parametrize(
    "email", ["MERT@example.com", "not-an-email", "elif@example.com"]  # taken, invalid, unchanged
)
def test_new_email_must_be_valid_free_and_new(elif_user, email):
    User.objects.create_user("mert", "mert@example.com", PW)

    response = change_email(web_login(elif_user), email)

    assert "email" in field_errors(response)