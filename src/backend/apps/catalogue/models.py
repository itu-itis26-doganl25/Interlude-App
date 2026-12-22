"""
Owner: Şevval. Song and album catalogue — WBS-1.4 data model.

Media files are stored through Django's default storage: local filesystem in
development, a private Azure Blob container in staging/production (WBS-6.1).
Streaming (WBS-8.1) hands out time-limited URLs to these files.
"""
import uuid
from pathlib import Path

from django.conf import settings
from django.core.exceptions import ValidationError
from django.db import models
from django.db.models.functions import Coalesce, Lower

from .validators import (
    read_audio_info,
    validate_audio_content,
    validate_audio_extension,
    validate_audio_size,
    validate_image_content,
    validate_image_extension,
    validate_image_size,
)


def _random_name(prefix: str, instance, filename: str) -> str:
    """
    Store files under an unguessable name grouped by artist, e.g.
    audio/12/3f2b...e1.mp3. The original filename is never used in the path.
    """
    ext = Path(filename).suffix.lower()
    return f"{prefix}/{instance.artist_id}/{uuid.uuid4().hex}{ext}"


def audio_upload_path(instance, filename: str) -> str:
    return _random_name("audio", instance, filename)


def cover_upload_path(instance, filename: str) -> str:
    return _random_name("covers", instance, filename)


class TimeStampedModel(models.Model):
    created_at = models.DateTimeField(auto_now_add=True)
    updated_at = models.DateTimeField(auto_now=True)

    class Meta:
        abstract = True


class Genre(models.Model):
    """
    One entry of the fixed genre list songs pick from (no free text, so no
    misspelled variants like "Hiphop" next to "Hip-Hop"). The defaults are
    seeded by migration 0004; admins can add more in the Django admin.
    Names are unique ignoring case.
    """

    name = models.CharField(max_length=50)

    class Meta:
        ordering = ["name"]
        constraints = [
            models.UniqueConstraint(Lower("name"), name="unique_genre_name_ignoring_case"),
        ]

    def __str__(self) -> str:
        return self.name

    def save(self, *args, **kwargs):
        self.name = self.name.strip()
        super().save(*args, **kwargs)


class AlbumQuerySet(models.QuerySet):
    def visible_to(self, user):
        """
        Albums with at least one song this user may see (the rule of
        Song.objects.visible_to), so an album of drafts, or of an artist whose songs
        were taken down, is not public. Admins see everything.
        """
        if user.is_authenticated and user.is_platform_admin:
            return self
        visible_songs = Song.objects.visible_to(user).filter(album=models.OuterRef("pk"))
        return self.filter(models.Exists(visible_songs))

    def visible_or_own(self, user):
        """`visible_to`, plus the musician's own albums that are still empty (Studio)."""
        visible = self.visible_to(user)
        if not user.is_authenticated:
            return visible
        return self.filter(models.Q(pk__in=visible.values("pk")) | models.Q(artist=user))


class Album(TimeStampedModel):
    title = models.CharField(max_length=200)
    artist = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="albums",
        limit_choices_to={"role": "musician"},
    )
    description = models.TextField(blank=True)
    cover = models.FileField(
        upload_to=cover_upload_path,
        blank=True,
        validators=[validate_image_extension, validate_image_size, validate_image_content],
    )
    release_date = models.DateField(null=True, blank=True)

    objects = AlbumQuerySet.as_manager()

    class Meta:
        ordering = ["-created_at"]
        indexes = [models.Index(fields=["title"])]

    def __str__(self) -> str:
        return self.title

class SongQuerySet(models.QuerySet):
    def visible_to(self, user):
        """
        Published songs for everyone; a musician also sees their own drafts;
        admins see everything. Every read path in the API goes through this.
        """
        qs = self.select_related("artist", "album").prefetch_related("genres")
        if not user.is_authenticated:
            return qs.filter(is_published=True)
        if user.is_platform_admin:
            return qs
        return qs.filter(models.Q(is_published=True) | models.Q(artist=user))

    def with_play_count(self):
        """
        Adds `play_count`: all plays of the song that count under the FR-36 rule
        (the same rule as trending), as a subquery like `like_count`.
        """
        from apps.analytics.models import ListeningEvent  # analytics imports this module
        from apps.analytics.services import counted_play

        plays = (
            ListeningEvent.objects.filter(counted_play(), song=models.OuterRef("pk"))
            .order_by()
            .values("song")
            .annotate(c=models.Count("*"))
            .values("c")
        )
        return self.annotate(
            play_count=Coalesce(models.Subquery(plays, output_field=models.IntegerField()), 0)
        )

    def with_like_info(self, user):
        """
        Adds `like_count` and `is_liked` (for this user) as subqueries, so a
        page of songs costs no extra queries and no GROUP BY.
        """
        likes = SongLike.objects.filter(song=models.OuterRef("pk"))
        count = (
            likes.order_by()
            .values("song")
            .annotate(c=models.Count("*"))
            .values("c")
        )
        qs = self.annotate(
            like_count=Coalesce(models.Subquery(count, output_field=models.IntegerField()), 0)
        )
        if user.is_authenticated:
            return qs.annotate(is_liked=models.Exists(likes.filter(user=user)))
        return qs.annotate(is_liked=models.Value(False, output_field=models.BooleanField()))


class Song(TimeStampedModel):
    title = models.CharField(max_length=200)
    artist = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="songs",
        limit_choices_to={"role": "musician"},
    )
    album = models.ForeignKey(
        Album,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="songs",
    )
    track_number = models.PositiveSmallIntegerField(null=True, blank=True)
    # Picked from the fixed Genre list; a song can have several (or none).
    genres = models.ManyToManyField(Genre, blank=True, related_name="songs")

    # Media — filled in by the upload flow (WBS-6.1)
    audio_file = models.FileField(
        upload_to=audio_upload_path,
        validators=[validate_audio_extension, validate_audio_size, validate_audio_content],
    )
    cover = models.FileField(
        upload_to=cover_upload_path,
        blank=True,
        validators=[validate_image_extension, validate_image_size, validate_image_content],
    )
    duration_seconds = models.PositiveIntegerField(null=True, blank=True)
    file_size = models.PositiveBigIntegerField(null=True, blank=True)
    mime_type = models.CharField(max_length=50, blank=True)

    # Musicians confirm they hold the rights (risk R-02); 
    rights_confirmed = models.BooleanField(default=False)
    # unpublished songs are hidden from search and streaming.
    is_published = models.BooleanField(default=False)

    objects = SongQuerySet.as_manager()

    class Meta:
        ordering = ["-created_at"]
        indexes = [
            models.Index(fields=["title"]),
            models.Index(fields=["is_published", "-created_at"]),
        ]
        constraints = [
            models.UniqueConstraint(
                fields=["album", "track_number"],
                condition=models.Q(album__isnull=False, track_number__isnull=False),
                name="unique_track_number_per_album",
            ),
            models.CheckConstraint(
                # Django 5.1+: `condition=`; on 5.0 or older use `check=`
                condition=models.Q(is_published=False) | models.Q(rights_confirmed=True),
                name="published_songs_have_rights_confirmed",
            ),
        ]

    
    def __str__(self) -> str:
        return self.title

    def save(self, *args, **kwargs):
            # A newly attached audio file (not yet in storage): read its metadata
            # from the content itself, never from what the client claims.
            # Covers both the API and the admin.
            # Validation (validators.py) is the gate; save() only records metadata
            # and never raises, so scripts/fixtures that skip validation still work.
            if self.audio_file and not self.audio_file._committed:
                self.file_size = self.audio_file.size
                try:
                    self.duration_seconds, self.mime_type = read_audio_info(self.audio_file)
                except ValidationError:
                    # Unreadable file (only possible when validation was skipped,
                    # e.g. test fixtures): keep whatever values were set explicitly.
                    pass
            super().save(*args, **kwargs)

    def clean(self) -> None:
        super().clean()
        if self.album_id and self.artist_id and self.album.artist_id != self.artist_id:
            raise ValidationError({"album": "A song can only be added to the artist's own album."})
        if self.is_published and not self.rights_confirmed:
            raise ValidationError(
                {"rights_confirmed": "Confirm you hold the rights before publishing."}
            )


class SongLike(models.Model):
    """A listener's like on a song (social features). One like per user per song."""

    user = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.CASCADE,
        related_name="song_likes",
    )
    song = models.ForeignKey(Song, on_delete=models.CASCADE, related_name="likes")
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["-created_at"]
        constraints = [
            models.UniqueConstraint(fields=["user", "song"], name="unique_like_per_user_song"),
        ]
        indexes = [models.Index(fields=["user", "-created_at"], name="songlike_user_recent_idx")]

    def __str__(self) -> str:
        return f"{self.user} likes {self.song}"
    
