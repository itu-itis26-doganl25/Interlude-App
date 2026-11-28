"""
Discovery from listening events (WBS-7.3, FR-55, FR-56): recently played, trending
this week and the listener's own history.

Recently played and history only ever read the requesting user's own events.
Trending is an aggregate over everyone's plays and exposes no listener (NFR-14).
"""

from datetime import timedelta

from django.contrib.auth.base_user import AbstractBaseUser
from django.db.models import Count, Max, Q, QuerySet
from django.utils import timezone

from apps.catalogue.models import Song

from .models import ListeningEvent
from .services import counted_play

RECENTLY_PLAYED_LIMIT = 10  # Efe's decision; FR-55 leaves N open
TRENDING_LIMIT = 10  # Project Plan v4, WBS-7.3: "top 10"
TRENDING_WINDOW = timedelta(days=7)  # FR-56: "the last 7 days"


def recently_played(user: AbstractBaseUser, limit: int = RECENTLY_PLAYED_LIMIT) -> list[Song]:
    """
    The user's most recently played distinct songs, newest first (FR-55). Any event
    marks a song as played; songs the user can no longer play are left out.
    Also meant for the listener profile (WBS-4.1).
    """
    playable = Song.objects.visible_to(user)
    latest = list(
        ListeningEvent.objects.filter(user=user, song__in=playable)
        .values("song")
        .annotate(last_played=Max("created_at"))
        .order_by("-last_played", "-song")
        .values_list("song", flat=True)[:limit]
    )
    songs = playable.in_bulk(latest)
    return [songs[song_id] for song_id in latest]


def trending(limit: int = TRENDING_LIMIT) -> list[Song]:
    """
    The most played published songs of the last 7 days (FR-56) under the FR-36 play
    rule. Songs without a play in the window are not listed.
    """
    since = timezone.now() - TRENDING_WINDOW
    in_window = Q(listening_events__created_at__gte=since)
    return list(
        Song.objects.filter(is_published=True)
        .select_related("artist", "album")
        .annotate(
            weekly_plays=Count(
                "listening_events", filter=in_window & counted_play("listening_events__")
            )
        )
        .filter(weekly_plays__gt=0)
        # Plan v4 breaks ties by like count; until the Like model (WBS-5.2) is
        # merged, ties fall back to the oldest song first.
        .order_by("-weekly_plays", "id")[:limit]
    )


def history(user: AbstractBaseUser) -> QuerySet[ListeningEvent]:
    """Every listen of the user, newest first: the `play` event that starts each listen."""
    return (
        ListeningEvent.objects.filter(
            user=user,
            event_type=ListeningEvent.EventType.PLAY,
            song__in=Song.objects.visible_to(user),
        )
        .select_related("song__artist", "song__album")
        .order_by("-created_at", "-id")
    )
