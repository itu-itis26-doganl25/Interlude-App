"""
Owner: Şevval. The listener's library: albums and other people's playlists they
saved. Liked songs (catalogue.SongLike), followed artists (profiles.Follow) and
the user's own playlists already live in their apps; the library API (views.py)
shows all of them together.
"""
from django.conf import settings
from django.db import models


class SavedAlbum(models.Model):
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="saved_albums"
    )
    album = models.ForeignKey("catalogue.Album", on_delete=models.CASCADE, related_name="saves")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(fields=["user", "album"], name="library_unique_saved_album"),
        ]

    def __str__(self) -> str:
        return f"{self.user_id} saved album {self.album_id}"


class SavedPlaylist(models.Model):
    """
    Someone else's playlist kept in the user's library. Only public playlists
    (Playlist.is_public) can be saved, whether or not they are on the owner's
    profile; if the owner makes it private it drops out of the library, and
    comes back if made public again.
    """

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="saved_playlists"
    )
    playlist = models.ForeignKey(
        "playlists.Playlist", on_delete=models.CASCADE, related_name="saves"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            models.UniqueConstraint(
                fields=["user", "playlist"], name="library_unique_saved_playlist"
            ),
        ]

    def __str__(self) -> str:
        return f"{self.user_id} saved playlist {self.playlist_id}"
