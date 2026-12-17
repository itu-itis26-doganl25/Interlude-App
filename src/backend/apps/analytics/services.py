"""
Aggregation of listening events into musician statistics (FR-36, FR-37, FR-38).

A play counts only once a listen completes or reaches 30 seconds (FR-36, Project
Plan v4): a `complete` event, or a `skip` event at `position_seconds >= 30`. A
`play` event only marks the start of a listen and is never counted on its own.

Likes (WBS-5.2) are counted when they were given: a like in a period is a like given
in that period that still stands (a removed like no longer exists).

Everything returned here is an aggregate: no function exposes which user listened
or liked (NFR-14, FR-39). Callers are responsible for restricting `songs` to the requesting
musician's own tracks.
"""

from dataclasses import dataclass
from datetime import date, datetime, time, timedelta
from enum import Enum

from django.contrib.auth.base_user import AbstractBaseUser
from django.db.models import (
    Case,
    Count,
    DateField,
    F,
    IntegerField,
    OuterRef,
    Q,
    QuerySet,
    Subquery,
    Sum,
    When,
)
from django.db.models.functions import Coalesce, Trunc
from django.utils import timezone

from apps.catalogue.models import Song, SongLike
from apps.profiles.models import Follow

from .models import ListeningEvent

EventType = ListeningEvent.EventType
TOP_TRACKS_LIMIT = 5
MIN_PLAY_SECONDS = 30  # FR-36
# Studio ranges, from the mobile Studio contract (src/mobile/src/services/studioService.ts).
STUDIO_RANGE_DAYS = {"7d": 7, "30d": 30, "90d": 90}


def counted_play(prefix: str = "") -> Q:
    """Events that count as a play; `prefix` is the lookup path from the queried model."""
    return Q(**{f"{prefix}event_type": EventType.COMPLETE}) | Q(
        **{
            f"{prefix}event_type": EventType.SKIP,
            f"{prefix}position_seconds__gte": MIN_PLAY_SECONDS,
        }
    )


class Interval(str, Enum):
    DAY = "day"
    WEEK = "week"
    MONTH = "month"


@dataclass(frozen=True)
class TrackStats:
    song_id: int
    title: str
    plays: int
    skips: int
    completions: int
    likes: int


def _bounds(start: date, end: date) -> tuple[datetime, datetime]:
    """Inclusive local dates -> half-open aware datetime range [start, end + 1 day)."""
    tz = timezone.get_current_timezone()
    return (
        datetime.combine(start, time.min, tzinfo=tz),
        datetime.combine(end + timedelta(days=1), time.min, tzinfo=tz),
    )


def events_between(start: date, end: date) -> QuerySet[ListeningEvent]:
    lower, upper = _bounds(start, end)
    return ListeningEvent.objects.filter(created_at__gte=lower, created_at__lt=upper)


def likes_between(start: date, end: date) -> QuerySet[SongLike]:
    lower, upper = _bounds(start, end)
    return SongLike.objects.filter(created_at__gte=lower, created_at__lt=upper)


def track_stats(songs: QuerySet[Song], start: date, end: date) -> list[TrackStats]:
    """Per-track counts for every given song (zero rows included), most played first."""
    lower, upper = _bounds(start, end)
    # A subquery, because joining the likes next to the events would multiply the rows.
    likes = (
        likes_between(start, end)
        .filter(song=OuterRef("pk"))
        .order_by()
        .values("song")
        .annotate(total=Count("id"))
        .values("total")
    )
    in_range = Q(listening_events__created_at__gte=lower, listening_events__created_at__lt=upper)

    def count(condition: Q) -> Count:
        return Count("listening_events", filter=in_range & condition)

    def of_type(event_type: str) -> Q:
        return Q(listening_events__event_type=event_type)

    rows = (
        songs.annotate(
            plays=count(counted_play("listening_events__")),
            skips=count(of_type(EventType.SKIP)),
            completions=count(of_type(EventType.COMPLETE)),
            likes_in_range=Coalesce(Subquery(likes, output_field=IntegerField()), 0),
        )
        .order_by("-plays", "title", "id")
        .values_list("id", "title", "plays", "skips", "completions", "likes_in_range")
    )
    return [TrackStats(*row) for row in rows]


def top_tracks(stats: list[TrackStats], limit: int = TOP_TRACKS_LIMIT) -> list[TrackStats]:
    """Ranking of the most played tracks; tracks without plays are not ranked."""
    return [s for s in stats if s.plays > 0][:limit]


def _bucket_start(day: date, interval: Interval) -> date:
    if interval is Interval.WEEK:
        return day - timedelta(days=day.weekday())  # ISO weeks start on Monday
    if interval is Interval.MONTH:
        return day.replace(day=1)
    return day


def _next_bucket(bucket: date, interval: Interval) -> date:
    if interval is Interval.WEEK:
        return bucket + timedelta(weeks=1)
    if interval is Interval.MONTH:
        return (bucket.replace(day=28) + timedelta(days=4)).replace(day=1)
    return bucket + timedelta(days=1)


def plays_over_time(
    songs: QuerySet[Song], start: date, end: date, interval: Interval
) -> list[dict[str, date | int]]:
    """Play counts per period, with empty periods filled in so charts stay continuous."""
    counts = dict(
        events_between(start, end)
        .filter(counted_play(), song__in=songs)
        .annotate(
            period=Trunc(
                "created_at",
                interval.value,
                output_field=DateField(),
                tzinfo=timezone.get_current_timezone(),
            )
        )
        .values("period")
        .annotate(plays=Count("id"))
        .values_list("period", "plays")
    )

    series: list[dict[str, date | int]] = []
    bucket = _bucket_start(start, interval)
    while bucket <= end:
        series.append({"period": bucket, "plays": counts.get(bucket, 0)})
        bucket = _next_bucket(bucket, interval)
    return series


def new_followers(musician: AbstractBaseUser, start: date, end: date) -> int:
    """
    Follows the musician gained between two inclusive local dates (WBS-13.1). Like the
    profile's follower count, only follows that still stand, from active accounts: an
    unfollow deletes the row, so it also lowers the period it was given in.
    """
    lower, upper = _bounds(start, end)
    return Follow.objects.filter(
        followee=musician,
        follower__is_active=True,
        created_at__gte=lower,
        created_at__lt=upper,
    ).count()


@dataclass(frozen=True)
class StudioMetrics:
    """Studio figures for one period (Project Plan v4, WBS-12.2); all aggregates."""

    plays: int
    unique_listeners: int
    listening_seconds: int
    completion_rate: float | None
    skip_rate: float | None
    room_plays: int
    solo_plays: int
    likes: int


def _percent(part: int, whole: int) -> float | None:
    """Share of listens started, 0-100 with one decimal; None when nothing started.

    Capped at 100: a listen that started before the period but ended inside it
    has its end event in the period and its start outside.
    """
    if whole == 0:
        return None
    return round(min(100.0, 100 * part / whole), 1)


def listening_seconds() -> Coalesce:
    """
    Aggregate over events: the track length for a complete (the reached position if
    the length is unknown), the reached position for a skip. Seeking moves the
    position, so this is an estimate.
    """
    return Coalesce(
        Sum(
            Case(
                When(
                    event_type=EventType.COMPLETE,
                    then=Coalesce(F("song__duration_seconds"), F("position_seconds")),
                ),
                When(event_type=EventType.SKIP, then=F("position_seconds")),
                default=0,
            )
        ),
        0,
    )


def studio_metrics(songs: QuerySet[Song], start: date, end: date) -> StudioMetrics:
    """
    Studio figures for the given songs between two inclusive local dates, in two
    queries (events, likes). Definitions (Efe, 6 Dec 2026):
    - plays: the FR-36 play rule; room vs solo split them by the event's room.
    - unique listeners: distinct users with a counted play. Events of deleted
      accounts (user = NULL) count as plays but not as listeners.
    - completion / skip rate: complete / skip events per listen started (play event).
    - listening time: see `listening_seconds`.
    - likes: likes given to the songs in the period that still stand (mobile Studio
      contract, `totalLikes`).
    """
    played = counted_play()
    totals = (
        events_between(start, end)
        .filter(song__in=songs)
        .aggregate(
            plays=Count("id", filter=played),
            room_plays=Count("id", filter=played & Q(room__isnull=False)),
            unique_listeners=Count("user", filter=played, distinct=True),
            starts=Count("id", filter=Q(event_type=EventType.PLAY)),
            completions=Count("id", filter=Q(event_type=EventType.COMPLETE)),
            skips=Count("id", filter=Q(event_type=EventType.SKIP)),
            listening_seconds=listening_seconds(),
        )
    )
    return StudioMetrics(
        plays=totals["plays"],
        unique_listeners=totals["unique_listeners"],
        listening_seconds=totals["listening_seconds"],
        completion_rate=_percent(totals["completions"], totals["starts"]),
        skip_rate=_percent(totals["skips"], totals["starts"]),
        room_plays=totals["room_plays"],
        solo_plays=totals["plays"] - totals["room_plays"],
        likes=likes_between(start, end).filter(song__in=songs).count(),
    )
