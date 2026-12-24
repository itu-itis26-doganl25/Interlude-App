"""
API tests for profiles (WBS-4.1) against the Mobile–Backend Integration Contract.
"""

import json
from datetime import date

import pytest
from django.urls import reverse
from rest_framework import status

from apps.catalogue.models import SongLike

pytestmark = pytest.mark.django_db


def profile_url(user):
    return reverse("profiles:detail", args=[user.pk])


ME = "profiles:me"


def assert_field_error(response, field):
    """The shared error format (WBS-1.6) names the invalid field in the message."""
    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert response.data["error"]["code"] == "validation_error"
    assert f"{field}:" in response.data["error"]["message"]


# --- viewing ---


def test_profile_requires_login(api_client, listener):
    assert api_client.get(profile_url(listener)).status_code == status.HTTP_401_UNAUTHORIZED


def test_listener_profile_shows_recently_played(api_client, listener, musician, make_song, play):
    old, new = make_song(musician, "Old"), make_song(musician, "New")
    play(old, listener)
    play(new, listener)
    api_client.force_authenticate(musician)

    data = api_client.get(profile_url(listener)).data

    assert data["user"]["username"] == "listener1"
    assert [s["title"] for s in data["recently_played"]] == ["New", "Old"]
    assert "popular_songs" not in data
    assert data["is_me"] is False


def test_profile_never_shows_email(api_client, listener, musician):
    api_client.force_authenticate(listener)

    data = api_client.get(profile_url(musician)).data

    assert "email" not in data["user"]
    assert set(data["user"]) == {"id", "username", "display_name", "avatar_url", "role"}


def test_musician_profile_shows_popular_songs_and_albums(
    api_client, listener, musician, make_song, make_album, play
):
    hit, quiet = make_song(musician, "Hit"), make_song(musician, "Quiet")
    make_song(musician, "Draft", published=False)
    for _ in range(3):
        play(hit, listener)
    play(quiet, listener)
    # Only albums with a published song are shown to others.
    for title, released, published in (
        ("Undated", None, True),
        ("Older", date(2024, 1, 1), True),
        ("Newer", date(2026, 1, 1), True),
        ("Drafts", date(2026, 2, 1), False),
    ):
        make_song(musician, f"{title} track", published=published,
                  album=make_album(musician, title, release_date=released))
    make_album(musician, "Empty")
    api_client.force_authenticate(listener)

    data = api_client.get(profile_url(musician)).data

    assert [(s["title"], s["play_count"]) for s in data["popular_songs"][:2]] == [
        ("Hit", 3),
        ("Quiet", 1),
    ]
    assert "Draft" not in [s["title"] for s in data["popular_songs"]]  # the draft is never shown
    assert [a["title"] for a in data["albums"]] == ["Newer", "Older", "Undated"]
    assert "recently_played" not in data


def test_popular_songs_say_which_ones_the_viewer_likes(
    api_client, listener, other_listener, musician, make_song
):
    mine, theirs = make_song(musician, "Mine"), make_song(musician, "Theirs")
    SongLike.objects.create(user=listener, song=mine)
    SongLike.objects.create(user=other_listener, song=theirs)
    api_client.force_authenticate(listener)

    songs = api_client.get(profile_url(musician)).data["popular_songs"]

    assert {s["title"]: s["is_liked"] for s in songs} == {"Mine": True, "Theirs": False}


def test_musician_sees_own_draft_albums_on_the_profile(
    api_client, musician, make_song, make_album
):
    make_song(musician, published=False, album=make_album(musician, "Drafts"))
    api_client.force_authenticate(musician)

    assert [a["title"] for a in api_client.get(reverse(ME)).data["albums"]] == ["Drafts"]


def test_deactivated_or_unknown_user_is_not_found(api_client, listener, musician):
    musician.is_active = False
    musician.save()
    api_client.force_authenticate(listener)

    assert api_client.get(profile_url(musician)).status_code == status.HTTP_404_NOT_FOUND
    assert api_client.get("/api/profiles/999999/").status_code == status.HTTP_404_NOT_FOUND


def test_my_profile(api_client, listener):
    api_client.force_authenticate(listener)

    data = api_client.get(reverse(ME)).data

    assert data["is_me"] is True
    assert data["user"]["id"] == listener.pk


# --- editing ---


def test_edit_display_name_and_bio_returns_user(api_client, listener):
    api_client.force_authenticate(listener)

    response = api_client.patch(
        reverse(ME), {"display_name": "Melis Şahin", "bio": "Indie and jazz."}, format="json"
    )

    assert response.status_code == status.HTTP_200_OK
    assert response.data["display_name"] == "Melis Şahin"
    assert response.data["email"] == "listener1@example.com"  # the full own user
    listener.refresh_from_db()
    assert listener.bio == "Indie and jazz."


@pytest.mark.parametrize(
    "payload, field",
    [
        ({"display_name": "M"}, "display_name"),
        ({"display_name": "x" * 41}, "display_name"),
        ({"bio": "x" * 161}, "bio"),
    ],
)
def test_edit_rejects_invalid_text(api_client, listener, payload, field):
    api_client.force_authenticate(listener)

    response = api_client.patch(reverse(ME), payload, format="json")

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert_field_error(response, field)


def test_musician_saves_links(api_client, musician):
    api_client.force_authenticate(musician)
    links = [
        {"label": "Website", "url": "https://artist.example.com"},
        {"label": "Bandcamp", "url": "http://artist.bandcamp.com/music"},
    ]

    response = api_client.patch(reverse(ME), {"links": links}, format="json")

    assert response.status_code == status.HTTP_200_OK
    musician.refresh_from_db()
    assert musician.links == links


def test_links_can_be_sent_as_json_text_in_multipart(api_client, musician):
    api_client.force_authenticate(musician)
    links = [{"label": "Site", "url": "https://artist.example.com"}]

    response = api_client.patch(reverse(ME), {"links": json.dumps(links)}, format="multipart")

    assert response.status_code == status.HTTP_200_OK
    musician.refresh_from_db()
    assert musician.links == links


def link(url="https://a.example.com", label="Site"):
    return {"label": label, "url": url}


@pytest.mark.parametrize(
    "links",
    [
        [link(url="ftp://a.example.com")],                       # not http(s)
        [link(url="https://good.example.com@evil.example.com")],  # "@" in the host part
        [link(url="not a url")],
        [link(label="")],                                          # label 1-30
        [link(label="x" * 31)],
        [link(), link(url="https://A.example.com/")],              # same address twice
        [link(url=f"https://{i}.example.com") for i in range(6)],  # at most 5
    ],
)
def test_invalid_links_are_rejected(api_client, musician, links):
    api_client.force_authenticate(musician)

    response = api_client.patch(reverse(ME), {"links": links}, format="json")

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert_field_error(response, "links")


def test_listeners_cannot_add_links(api_client, listener):
    api_client.force_authenticate(listener)

    response = api_client.patch(reverse(ME), {"links": [link()]}, format="json")

    assert response.status_code == status.HTTP_400_BAD_REQUEST


# --- avatar ---


def test_upload_and_remove_avatar(api_client, listener, png_file):
    api_client.force_authenticate(listener)

    uploaded = api_client.patch(reverse(ME), {"avatar": png_file()}, format="multipart")

    assert uploaded.status_code == status.HTTP_200_OK
    assert uploaded.data["avatar_url"]
    assert api_client.get(reverse("auth:me")).data["avatar_url"] == uploaded.data["avatar_url"]

    removed = api_client.patch(reverse(ME), {"remove_avatar": True}, format="json")

    assert removed.data["avatar_url"] is None


def test_avatar_must_really_be_an_image(api_client, listener, png_file):
    api_client.force_authenticate(listener)
    fake = png_file(content=b"this is plain text pretending to be a png")

    response = api_client.patch(reverse(ME), {"avatar": fake}, format="multipart")

    assert response.status_code == status.HTTP_400_BAD_REQUEST
    assert_field_error(response, "avatar")


def test_avatar_too_large(api_client, listener, png_file, settings):
    settings.MAX_IMAGE_UPLOAD_MB = 0  # every non-empty file is too large
    api_client.force_authenticate(listener)

    response = api_client.patch(reverse(ME), {"avatar": png_file()}, format="multipart")

    assert response.status_code == status.HTTP_400_BAD_REQUEST


def test_cannot_upload_and_remove_avatar_together(api_client, listener, png_file):
    api_client.force_authenticate(listener)

    response = api_client.patch(
        reverse(ME), {"avatar": png_file(), "remove_avatar": "true"}, format="multipart"
    )

    assert response.status_code == status.HTTP_400_BAD_REQUEST
