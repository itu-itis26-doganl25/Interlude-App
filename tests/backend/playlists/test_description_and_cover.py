"""
Playlist description and cover picture: set on create or edit, cleared, validated,
and the old file removed from storage when it is replaced or the playlist deleted.
"""

import io

import pytest
from django.core.files.storage import default_storage
from django.core.files.uploadedfile import SimpleUploadedFile
from django.urls import reverse
from PIL import Image

from apps.playlists.models import Playlist

pytestmark = pytest.mark.django_db

PLAYLISTS = reverse("playlists:playlist-list")


def detail(playlist_id: int) -> str:
    return reverse("playlists:playlist-detail", args=[playlist_id])


def png(name="cover.png"):
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), "purple").save(buf, format="PNG")
    return SimpleUploadedFile(name, buf.getvalue(), content_type="image/png")


@pytest.fixture
def playlist(owner):
    return Playlist.objects.create(owner=owner, name="Road trip")


def test_new_playlist_has_empty_description_and_no_cover(client_for, owner):
    response = client_for(owner).post(PLAYLISTS, {"name": "Focus"}, format="json")

    assert response.status_code == 201
    assert response.data["description"] == ""
    assert response.data["cover_url"] is None


def test_create_with_description_and_cover(client_for, owner):
    response = client_for(owner).post(
        PLAYLISTS,
        {"name": "Focus", "description": "  Deep work  ", "cover": png()},
        format="multipart",
    )

    assert response.status_code == 201
    assert response.data["description"] == "Deep work"
    assert response.data["cover_url"]
    playlist = Playlist.objects.get()
    assert playlist.cover.name.startswith(f"playlist-covers/{owner.id}/")
    assert "cover" not in response.data  # write-only


def test_edit_description(client_for, owner, playlist):
    response = client_for(owner).patch(
        detail(playlist.id), {"description": "Songs for the highway"}, format="json"
    )

    assert response.status_code == 200
    assert response.data["description"] == "Songs for the highway"


def test_description_line_breaks_become_spaces(client_for, owner, playlist):
    response = client_for(owner).patch(
        detail(playlist.id), {"description": "first line\n\n  second\r\nthird "}, format="json"
    )

    assert response.status_code == 200
    assert response.data["description"] == "first line second third"


def test_description_too_long_is_rejected(client_for, owner, playlist):
    response = client_for(owner).patch(
        detail(playlist.id), {"description": "x" * 201}, format="json"
    )
    assert response.status_code == 400


def test_replacing_cover_deletes_old_file(
    client_for, owner, playlist, django_capture_on_commit_callbacks
):
    client = client_for(owner)
    client.patch(detail(playlist.id), {"cover": png()}, format="multipart")
    old = Playlist.objects.get().cover.name
    assert default_storage.exists(old)

    with django_capture_on_commit_callbacks(execute=True):
        response = client.patch(detail(playlist.id), {"cover": png("b.png")}, format="multipart")

    assert response.status_code == 200
    new = Playlist.objects.get().cover.name
    assert new != old
    assert not default_storage.exists(old)
    assert default_storage.exists(new)


def test_remove_cover(client_for, owner, playlist, django_capture_on_commit_callbacks):
    client = client_for(owner)
    client.patch(detail(playlist.id), {"cover": png()}, format="multipart")
    old = Playlist.objects.get().cover.name

    with django_capture_on_commit_callbacks(execute=True):
        response = client.patch(detail(playlist.id), {"remove_cover": True}, format="json")

    assert response.status_code == 200
    assert response.data["cover_url"] is None
    assert not default_storage.exists(old)


def test_cover_and_remove_together_is_rejected(client_for, owner, playlist):
    response = client_for(owner).patch(
        detail(playlist.id), {"cover": png(), "remove_cover": "true"}, format="multipart"
    )
    assert response.status_code == 400


def test_non_image_cover_is_rejected(client_for, owner, playlist):
    fake = SimpleUploadedFile("cover.png", b"not an image", content_type="image/png")
    response = client_for(owner).patch(detail(playlist.id), {"cover": fake}, format="multipart")

    assert response.status_code == 400
    assert not Playlist.objects.get().cover


def test_deleting_playlist_deletes_cover(
    client_for, owner, playlist, django_capture_on_commit_callbacks
):
    client = client_for(owner)
    client.patch(detail(playlist.id), {"cover": png()}, format="multipart")
    name = Playlist.objects.get().cover.name

    with django_capture_on_commit_callbacks(execute=True):
        assert client.delete(detail(playlist.id)).status_code == 204

    assert not default_storage.exists(name)


def test_other_user_cannot_change_cover(client_for, other_user, playlist):
    response = client_for(other_user).patch(
        detail(playlist.id), {"cover": png()}, format="multipart"
    )
    assert response.status_code == 404


def test_public_playlist_shows_description_and_cover_to_others(
    client_for, owner, other_user, playlist
):
    client_for(owner).patch(
        detail(playlist.id),
        {"description": "Summer", "cover": png(), "is_public": "true"},
        format="multipart",
    )

    response = client_for(other_user).get(detail(playlist.id))

    assert response.status_code == 200
    assert response.data["description"] == "Summer"
    assert response.data["cover_url"]
