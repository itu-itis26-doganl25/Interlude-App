"""
A listener's own statistics ("Your stats", WBS-12.2): plays, listening time and the
songs, artists, albums and genres they played most in a period.

Only ever reads the requesting user's own events, in rooms and alone. Songs the user
can no longer open are left out everywhere, as in the listening history (WBS-7.3).
"""

from dataclasses import dataclass
from datetime import date

from django.contrib.auth.base_user import AbstractBaseUser
from django.db.models import Count, QuerySet

from apps.catalogue.models import Album, Song

from .models import ListeningEvent
from .services import counted_play, events_between, listening_seconds

LISTENER_TOP_LIMIT = 5  # Efe's decision (16 Dec)
# The profile's "On repeat" asks for more top songs (?top=); never more than this.
LISTENER_TOP_SONGS_MAX = 50


@dataclass(frozen=True)
class ListenerStats:
    plays: int
    listening_seconds: int
    top_songs: list[dict]
    top_artists: list[dict]
    top_albums: list[dict]
    top_genres: list[dict]


def listener_stats(
    user: AbstractBaseUser, start: date, end: date, top_songs: int = LISTENER_TOP_LIMIT
) -> ListenerStats:
    """
    The user's figures between two inclusive local dates, in a fixed number of
    queries. Plays follow the FR-36 rule and listening time the Studio definition
    (`services.listening_seconds`). A song with several genres counts for each of
    them. Ties are ordered by name, then id. `top_songs` sets how many songs are
    listed (the other lists stay at LISTENER_TOP_LIMIT).
    """
    playable = Song.objects.visible_to(user)
    events = events_between(start, end).filter(user=user, song__in=playable)
    plays = events.filter(counted_play())
    totals = events.aggregate(
        plays=Count("id", filter=counted_play()), listening_seconds=listening_seconds()
    )
    return ListenerStats(
        plays=totals["plays"],
        listening_seconds=totals["listening_seconds"],
        top_songs=_top(plays, "song", "song__title", playable, limit=top_songs),
        top_artists=[
            {
                "artist": {
                    "id": row["song__artist"],
                    "username": row["song__artist__username"],
                    "display_name": (
                        row["song__artist__display_name"] or row["song__artist__username"]
                    ),
                },
                "plays": row["plays"],
            }
            for row in _ranked(
                plays, "song__artist", "song__artist__username", "song__artist__display_name"
            )
        ],
        top_albums=_top(
            plays.filter(song__album__isnull=False),
            "song__album",
            "song__album__title",
            Album.objects.select_related("artist"),
        ),
        top_genres=[
            {"name": row["song__genres__name"], "plays": row["plays"]}
            for row in _ranked(
                plays.filter(song__genres__isnull=False), "song__genres", "song__genres__name"
            )
        ],
    )


def _ranked(
    plays: QuerySet[ListeningEvent], key: str, name: str, *extra: str,
    limit: int = LISTENER_TOP_LIMIT,
) -> QuerySet:
    """The most played values of `key`, with their plays, `name` and any `extra` fields."""
    return (
        plays.order_by()
        .values(key, name, *extra)
        .annotate(plays=Count("id"))
        .order_by("-plays", name, key)[:limit]
    )


def _top(
    plays: QuerySet[ListeningEvent], key: str, name: str, objects: QuerySet,
    limit: int = LISTENER_TOP_LIMIT,
) -> list[dict]:
    """The most played songs or albums as `{"item": object, "plays": n}`."""
    rows = list(_ranked(plays, key, name, limit=limit))
    found = objects.in_bulk([row[key] for row in rows])
    return [{"item": found[row[key]], "plays": row["plays"]} for row in rows if row[key] in found]
