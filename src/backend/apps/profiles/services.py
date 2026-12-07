"""
Owner: Sudenaz. What a profile page shows, by role (WBS-4.1).

Listener: recently played songs (+ followed artists once WBS-4.3 lands).
Musician: popular songs and albums. Only published songs ever appear.
"""

from django.db.models import Count, F, QuerySet

from apps.analytics.discovery import recently_played
from apps.analytics.services import counted_play
from apps.catalogue.models import Album, Song

POPULAR_SONGS_LIMIT = 5


def popular_songs(musician, limit: int = POPULAR_SONGS_LIMIT) -> list[Song]:
    """The musician's most played published songs, all time, under the FR-36 play rule."""
    return list(
        Song.objects.filter(artist=musician, is_published=True)
        .select_related("artist", "album")
        .annotate(
            play_count=Count("listening_events", filter=counted_play("listening_events__"))
        )
        .order_by("-play_count", "-created_at")[:limit]
    )


def albums(musician) -> QuerySet[Album]:
    """Newest release first; albums without a release date last."""
    return Album.objects.filter(artist=musician).order_by(
        F("release_date").desc(nulls_last=True), "-created_at"
    )


def recently_played_songs(user) -> list[Song]:
    """Reuses Efe Arda's discovery query (WBS-7.3) so both pages agree."""
    return recently_played(user)
