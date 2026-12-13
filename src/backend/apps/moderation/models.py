"""
Copyright reports and takedowns (WBS-3.3, FR-11, FR-52, UC-22). Owner: C (Sudenaz).

A takedown unpublishes the song, so every read path that hides unpublished songs
(search, profiles, playlists, discovery, streaming) hides it too; the report records why.
"""

from django.conf import settings
from django.db import models
from django.db.models import Q


class CopyrightReport(models.Model):
    class Status(models.TextChoices):
        OPEN = "open", "Open"
        REMOVED = "removed", "Content removed"
        REJECTED = "rejected", "Rejected"

    # SET_NULL: a report outlives its reporter, so an open complaint is still reviewed
    # if the reporter deletes their account (WBS-4.5).
    reporter = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="copyright_reports",
    )
    song = models.ForeignKey(
        "catalogue.Song", on_delete=models.CASCADE, related_name="copyright_reports"
    )
    description = models.TextField(max_length=1000)
    status = models.CharField(max_length=10, choices=Status.choices, default=Status.OPEN)
    created_at = models.DateTimeField(auto_now_add=True)
    handled_by = models.ForeignKey(
        settings.AUTH_USER_MODEL,
        on_delete=models.SET_NULL,
        null=True,
        blank=True,
        related_name="handled_copyright_reports",
    )
    handled_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at", "-id"]
        constraints = [
            # A user can report the same song again only after the first report is closed.
            models.UniqueConstraint(
                fields=["reporter", "song"],
                condition=Q(status="open"),
                name="moderation_one_open_report_per_user_song",
            ),
        ]
        indexes = [models.Index(fields=["status", "-created_at"], name="moderation_status_idx")]

    def __str__(self) -> str:
        return f"Report {self.pk} on song {self.song_id} ({self.status})"