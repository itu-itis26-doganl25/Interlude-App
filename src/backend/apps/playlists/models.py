"""
Owner: E (Efe). User playlists — WBS-8.3 (FR-47, FR-48, UC-18).

The playlist UI and player-queue integration (WBS-8.4) and profile pages
(WBS-4.2) consume these through the REST API.
"""

import uuid
from pathlib import Path

from django.conf import settings
from django.db import models

from apps.catalogue.validators import (
    validate_image_content,
    validate_image_extension,
    validate_image_size,
)


def playlist_cover_upload_path(instance, filename: str) -> str:
    """playlist-covers/<owner id>/<random>.jpg: the original file name is never used."""
    ext = Path(filename).suffix.lower()
    return f"playlist-covers/{instance.owner_id}/{uuid.uuid4().hex}{ext}"


class Playlist(models.Model):
    owner = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="playlists"
    )
    name = models.CharField(max_length=100)
    description = models.CharField(max_length=200, blank=True)
    cover = models.FileField(
        upload_to=playlist_cover_upload_path,
        blank=True,
        validators=[validate_image_extension, validate_image_size, validate_image_content],
    )
    # "Public": any logged-in user can open the playlist (e.g. from a link) and
    # save it to their library. Private playlists are visible only to their owner.
    is_public = models.BooleanField(default=False)
    # FR-48 "Show on my profile": also listed on the owner's profile. Only a
    # public playlist can be shown there (see the check constraint).
    is_displayed = models.BooleanField(default=False)
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        indexes = [models.Index(fields=["owner", "is_displayed"])]
        constraints = [
            models.CheckConstraint(
                condition=~models.Q(name=""), name="playlists_playlist_name_not_blank"
            ),
            models.CheckConstraint(
                condition=models.Q(is_displayed=False) | models.Q(is_public=True),
                name="playlists_displayed_playlist_is_public",
            ),
        ]

    def __str__(self) -> str:
        return self.name


class PlaylistItem(models.Model):
    """
    A song at a position in a playlist. A song is added only once (services.py checks
    under a lock); playlists from before that rule may still hold it twice, which is
    why there is no unique constraint on (playlist, song).
    """

    playlist = models.ForeignKey(Playlist, on_delete=models.CASCADE, related_name="items")
    song = models.ForeignKey("catalogue.Song", on_delete=models.CASCADE, related_name="+")
    # Songs keep the order they were added in (UC-18 step 5); removing one leaves a gap.
    position = models.PositiveIntegerField()
    added_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["position"]
        constraints = [
            models.UniqueConstraint(
                fields=["playlist", "position"], name="playlists_unique_item_position"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.playlist_id}#{self.position}: {self.song_id}"
