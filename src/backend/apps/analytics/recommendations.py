"""
Up-next recommendations (WBS-7.6, Project Plan v4): given the song that is playing
and the songs already queued, up to 10 playable songs, best first — same artist and
genre first, then trending. A simple rule, no model or training (Charter: no AI
recommendation engine). Everything is an aggregate; no listener is exposed (NFR-14).
"""

from django.db.models import Case, Count, Exists, IntegerField, OuterRef, Q, Value, When
from django.utils import timezone

from apps.catalogue.models import Song

from .discovery import TRENDING_WINDOW
from .services import counted_play

UP_NEXT_LIMIT = 10  # Project Plan v4, WBS-7.6: "up to 10 playable songs"
MAX_EXCLUDED_SONGS = 100  # Efe's decision (6 Dec); the plan leaves it open

# Ranking tiers, best first.
SAME_ARTIST_AND_GENRE, SAME_ARTIST, SAME_GENRE, TRENDING_ONLY = range(4)


def up_next(seed: Song, exclude: list[int], limit: int = UP_NEXT_LIMIT) -> list[Song]:
    """
    Published songs other than the seed and the excluded ones, ranked by tier:
    same artist and genre, same artist, same genre (sharing at least one of the
    seed's genres), then any other song played this week. Inside a tier, more
    plays this week (FR-36 rule) first, then the oldest song. Songs in no tier
    are not recommended.
    """
    same_artist = Q(artist_id=seed.artist_id)
    # Shares at least one of the seed's genres. Exists, not a join, so a song
    # sharing two genres is not counted twice; the seed's genres are read inside
    # the same query. A seed without genres matches nothing here.
    tags = Song.genres.through.objects
    seed_genres = tags.filter(song_id=seed.pk).values("genre_id")
    same_genre = Exists(tags.filter(song=OuterRef("pk"), genre_id__in=seed_genres))
    since = timezone.now() - TRENDING_WINDOW
    weekly = Q(listening_events__created_at__gte=since) & counted_play("listening_events__")

    return list(
        Song.objects.filter(is_published=True)
        .exclude(pk__in=[seed.pk, *exclude])
        .select_related("artist", "album")
        .prefetch_related("genres")
        .annotate(
            tier=Case(
                When(same_artist & same_genre, then=Value(SAME_ARTIST_AND_GENRE)),
                When(same_artist, then=Value(SAME_ARTIST)),
                When(same_genre, then=Value(SAME_GENRE)),
                default=Value(TRENDING_ONLY),
                output_field=IntegerField(),
            ),
            weekly_plays=Count("listening_events", filter=weekly),
        )
        .filter(Q(tier__lt=TRENDING_ONLY) | Q(weekly_plays__gt=0))
        .order_by("tier", "-weekly_plays", "id")[:limit]
    )
