"""Deleting your own account (WBS-4.5, FR-63, SC-08)."""

import pytest
from django.core.files.base import ContentFile
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from rest_framework import status
from rest_framework.test import APIClient

from apps.accounts.models import Role, User
from apps.analytics.models import ListeningEvent
from apps.catalogue.models import Song, SongLike
from apps.moderation.models import CopyrightReport
from apps.playlists.models import Playlist, PlaylistItem
from apps.profiles.models import Follow
from apps.rooms.models import ChatMessage, Room

PW = "Str0ng-pass!"

pytestmark = pytest.mark.django_db


@pytest.fixture(autouse=True)
def in_memory_storage(settings):
    """Uploaded files live in memory, so the test can check they are deleted."""
    settings.SECURE_SSL_REDIRECT = False
    settings.STORAGES = {
        **settings.STORAGES,
        "default": {"BACKEND": "django.core.files.storage.InMemoryStorage"},
    }


def make_user(username, role=Role.LISTENER):
    return User.objects.create_user(username, f"{username}@example.com", PW, role=role)


def make_song(artist, title="Track"):
    return Song.objects.create(
        title=title,
        artist=artist,
        audio_file=SimpleUploadedFile("t.mp3", b"\x00" * 16, content_type="audio/mpeg"),
        rights_confirmed=True,
        is_published=True,
    )


def signed_in(user):
    client = APIClient()
    client.login(username=user.username, password=PW)  # a real session, like the browser
    return client


def delete_me(client, password=PW):
    return client.delete(reverse("auth:me"), {"password": password}, format="json")


@pytest.fixture
def elif_user():
    return make_user("elif")


@pytest.fixture
def mert():
    return make_user("mert", Role.MUSICIAN)


# --- confirming and deleting (FR-63) ---


def test_user_deletes_their_account(elif_user):
    client = signed_in(elif_user)

    response = delete_me(client)

    assert response.status_code == status.HTTP_204_NO_CONTENT
    assert not User.objects.filter(pk=elif_user.pk).exists()
    assert client.get(reverse("auth:me")).status_code == status.HTTP_401_UNAUTHORIZED
    login = APIClient().post(
        reverse("auth:login"), {"username": "elif", "password": PW}, format="json"
    )
    assert login.status_code == status.HTTP_400_BAD_REQUEST


@pytest.mark.parametrize("password", ["wrong-pass!", ""])
def test_wrong_or_missing_password_deletes_nothing(elif_user, password):
    response = delete_me(signed_in(elif_user), password=password)

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert "password" in response.data["error"]["fields"]
    assert User.objects.filter(pk=elif_user.pk).exists()


def test_guests_cannot_delete_anything():
    response = APIClient().delete(reverse("auth:me"), {"password": PW}, format="json")

    assert response.status_code == status.HTTP_401_UNAUTHORIZED


def test_admins_cannot_delete_their_own_account():
    ada = make_user("ada", Role.ADMIN)

    response = delete_me(signed_in(ada))

    assert response.status_code == status.HTTP_403_FORBIDDEN
    assert User.objects.filter(pk=ada.pk).exists()


# --- what is deleted and what is kept (WBS-4.5) ---


def test_personal_data_is_deleted_and_other_peoples_data_stays(elif_user, mert):
    can = make_user("can")
    song = make_song(mert)
    Follow.objects.create(follower=elif_user, followee=mert)
    Follow.objects.create(follower=can, followee=elif_user)
    SongLike.objects.create(user=elif_user, song=song)
    playlist = Playlist.objects.create(owner=elif_user, name="Mine")
    PlaylistItem.objects.create(playlist=playlist, song=song, position=1)
    own_room = Room.objects.create(name="Elif's room", host=elif_user)
    ChatMessage.objects.create(room=own_room, author=can, text="hi")
    cans_room = Room.objects.create(name="Can's room", host=can)
    ChatMessage.objects.create(room=cans_room, author=elif_user, text="hello")
    ChatMessage.objects.create(room=cans_room, author=can, text="hey")

    assert delete_me(signed_in(elif_user)).status_code == status.HTTP_204_NO_CONTENT

    assert not Follow.objects.exists()
    assert not SongLike.objects.exists()
    assert not Playlist.objects.exists()
    assert not Room.objects.filter(pk=own_room.pk).exists()
    assert list(ChatMessage.objects.values_list("text", flat=True)) == ["hey"]
    # Other people's things are untouched.
    assert Room.objects.filter(pk=cans_room.pk).exists()
    assert Song.objects.filter(pk=song.pk).exists()


def test_listening_history_is_kept_without_the_user(elif_user, mert):
    event = ListeningEvent.objects.create(
        user=elif_user, song=make_song(mert), event_type=ListeningEvent.EventType.PLAY
    )

    delete_me(signed_in(elif_user))

    event.refresh_from_db()
    assert event.user is None  # play counts and trends stay correct


def test_a_musicians_songs_and_files_are_deleted(mert, django_capture_on_commit_callbacks):
    song = make_song(mert)
    mert.avatar.save("me.png", ContentFile(b"png"))
    storage = song.audio_file.storage
    files = [song.audio_file.name, mert.avatar.name]
    assert all(storage.exists(name) for name in files)

    with django_capture_on_commit_callbacks(execute=True):
        response = delete_me(signed_in(mert))

    assert response.status_code == status.HTTP_204_NO_CONTENT
    assert not Song.objects.filter(pk=song.pk).exists()
    assert not any(storage.exists(name) for name in files)


def test_mobile_refresh_tokens_stop_working(elif_user):
    tokens = APIClient().post(
        reverse("auth:token"), {"username": "elif", "password": PW}, format="json"
    ).data
    mobile = APIClient()
    mobile.credentials(HTTP_AUTHORIZATION=f"Bearer {tokens['access']}")

    assert delete_me(mobile).status_code == status.HTTP_204_NO_CONTENT

    refreshed = APIClient().post(
        reverse("auth:token-refresh"), {"refresh": tokens["refresh"]}, format="json"
    )
    assert refreshed.status_code == status.HTTP_401_UNAUTHORIZED


def test_open_copyright_reports_outlive_the_reporter(elif_user, mert):
    report = CopyrightReport.objects.create(
        reporter=elif_user, song=make_song(mert), description="Uploaded without permission."
    )

    delete_me(signed_in(elif_user))

    report.refresh_from_db()
    assert report.reporter is None
    assert report.status == CopyrightReport.Status.OPEN  # an admin still reviews it