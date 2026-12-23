"""
Discovery from listening events (WBS-7.3, FR-55, FR-56): recently played, trending
this week, the listener's own history and the browse feed (live public rooms,
trending and new releases in one response).

Recently played and history only ever read the requesting user's own events.
Trending is an aggregate over everyone's plays and exposes no listener (NFR-14).
"""

from datetime import timedelta

from django.contrib.auth.base_user import AbstractBaseUser
from django.db.models import Count, IntegerField, Max, OuterRef, Q, QuerySet, Subquery
from django.db.models.functions import Coalesce
from django.utils import timezone

from apps.catalogue.models import Album, Genre, Song, SongLike
from apps.rooms.models import Room

from .models import ListeningEvent
from .services import counted_play

RECENTLY_PLAYED_LIMIT = 10  # Efe's decision; FR-55 leaves N open
TRENDING_LIMIT = 10  # Project Plan v4, WBS-7.3: "top 10"
TRENDING_WINDOW = timedelta(days=7)  # FR-56: "the last 7 days"
BROWSE_ROOMS_LIMIT = 10  # Efe's decision (6 Dec); Plan v4 WBS-7.3 leaves it open
NEW_RELEASES_LIMIT = 10  # Efe's decision (6 Dec); FR-22 leaves it open
POPULAR_GENRES_LIMIT = 12  # fills the search page's genre grid (4 x 3)
POPULAR_GENRES_WINDOW = timedelta(days=30)  # longer than trending: genres need more plays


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
    rule. Songs without a play in the window are not listed. Ties are broken by the
    song's current like count (Project Plan v4, WBS-7.3), then the oldest song first.
    """
    since = timezone.now() - TRENDING_WINDOW
    in_window = Q(listening_events__created_at__gte=since)
    return list(
        Song.objects.filter(is_published=True)
        .select_related("artist", "album")
        .prefetch_related("genres")
        .annotate(
            weekly_plays=Count(
                "listening_events", filter=in_window & counted_play("listening_events__")
            ),
            like_total=_like_total(),
        )
        .filter(weekly_plays__gt=0)
        .order_by("-weekly_plays", "-like_total", "id")[:limit]
    )


def popular_genres(limit: int = POPULAR_GENRES_LIMIT) -> list[Genre]:
    """
    Genres with published songs, most played first: counted plays (FR-36 rule) of
    their published songs in the last 30 days, then how many published songs they
    have, then by name. Genres with no published song are left out, so every one
    leads somewhere. Each genre carries `plays` and `song_count`.
    """
    since = timezone.now() - POPULAR_GENRES_WINDOW
    published = Q(songs__is_published=True)
    return list(
        Genre.objects.filter(published)
        .annotate(
            plays=Count(
                "songs__listening_events",
                filter=published
                & Q(songs__listening_events__created_at__gte=since)
                & counted_play("songs__listening_events__"),
                distinct=True,
            ),
            song_count=Count("songs", filter=published, distinct=True),
        )
        .order_by("-plays", "-song_count", "name")[:limit]
    )


def _like_total() -> Coalesce:
    """
    A song's current like count (WBS-5.2) as a subquery: joining the likes next to
    the listening events would multiply the rows and inflate the play count.
    """
    likes = (
        SongLike.objects.filter(song=OuterRef("pk"))
        .order_by()
        .values("song")
        .annotate(total=Count("id"))
        .values("total")
    )
    return Coalesce(Subquery(likes, output_field=IntegerField()), 0)


def history(user: AbstractBaseUser) -> QuerySet[ListeningEvent]:
    """Every listen of the user, newest first: the `play` event that starts each listen."""
    return (
        ListeningEvent.objects.filter(
            user=user,
            event_type=ListeningEvent.EventType.PLAY,
            song__in=Song.objects.visible_to(user),
        )
        .select_related("song__artist", "song__album")
        .prefetch_related("song__genres")
        .order_by("-created_at", "-id")
    )


def live_public_rooms(limit: int = BROWSE_ROOMS_LIMIT) -> list[Room]:
    """
    Open public rooms, newest first, as in the room list (FR-27, WBS-9.3). Private
    rooms are never listed (FR-50). Read-only use of the rooms app's model.
    """
    return list(
        Room.objects.filter(is_active=True, is_private=False)
        .select_related("host", "current_song__artist", "current_song__album")
        .annotate(participant_count=Count("participants"))
        .order_by("-created_at", "-id")[:limit]
    )


def new_songs(limit: int = NEW_RELEASES_LIMIT) -> list[Song]:
    """The newest published songs (FR-22); drafts and removed songs are left out."""
    return list(
        Song.objects.filter(is_published=True)
        .select_related("artist", "album")
        .prefetch_related("genres")
        .order_by("-created_at", "-id")[:limit]
    )


def new_singles(limit: int = NEW_RELEASES_LIMIT) -> list[Song]:
    """The newest published standalone songs, independent of the album-track limit."""
    return list(
        Song.objects.filter(is_published=True, album__isnull=True)
        .select_related("artist", "album")
        .prefetch_related("genres")
        .order_by("-created_at", "-id")[:limit]
    )


def new_albums(limit: int = NEW_RELEASES_LIMIT) -> list[Album]:
    """The newest albums with at least one published song (FR-22)."""
    return list(
        Album.objects.select_related("artist")
        .annotate(song_count=Count("songs", filter=Q(songs__is_published=True)))
        .filter(song_count__gt=0)
        .order_by("-created_at", "-id")[:limit]
    )
