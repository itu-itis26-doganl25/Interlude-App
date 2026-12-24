"""
Owner: Sudenaz. What a profile page shows, by role (WBS-4.1).

Listener: recently played songs (+ followed artists once WBS-4.3 lands).
Musician: popular songs and albums. Only published songs ever appear.
"""

from django.db.models import BooleanField, Count, Exists, F, OuterRef, QuerySet, Value

from apps.accounts.models import Role
from apps.analytics.discovery import recently_played
from apps.analytics.services import counted_play
from apps.catalogue.models import Album, Song, SongLike

from .models import Follow

POPULAR_SONGS_LIMIT = 5
FOLLOWED_ARTISTS_LIMIT = 10


# ---------- following (WBS-4.3) ----------


def follower_count(user) -> int:
    """Active accounts that follow `user`."""
    return Follow.objects.filter(followee=user, follower__is_active=True).count()


def following_count(user) -> int:
    """Active accounts that `user` follows."""
    return Follow.objects.filter(follower=user, followee__is_active=True).count()


def is_following(viewer, user) -> bool:
    return (
        viewer.is_authenticated
        and viewer.pk != user.pk
        and Follow.objects.filter(follower=viewer, followee=user).exists()
    )


def follow_state(viewer, outer: str = "pk"):
    """
    Annotation: does `viewer` follow the row's user? `outer` names the column that holds
    that user's id ("pk" on users, "follower_id" or "followee_id" on follow rows).
    Anonymous viewers follow nobody.
    """
    if not viewer.is_authenticated:
        return Value(False, output_field=BooleanField())
    return Exists(Follow.objects.filter(follower=viewer, followee=OuterRef(outer)))


def followers_of(user, viewer) -> QuerySet[Follow]:
    """Rows of the people following `user`, newest first; `.follower` is the person."""
    return (
        Follow.objects.filter(followee=user, follower__is_active=True)
        .select_related("follower")
        .annotate(is_following=follow_state(viewer, "follower_id"))
        .order_by("-created_at", "-id")
    )


def following_of(user, viewer) -> QuerySet[Follow]:
    """Rows of the people `user` follows, newest first; `.followee` is the person."""
    return (
        Follow.objects.filter(follower=user, followee__is_active=True)
        .select_related("followee")
        .annotate(is_following=follow_state(viewer, "followee_id"))
        .order_by("-created_at", "-id")
    )


def friends_of(user) -> QuerySet[Follow]:
    """People who follow `user` and are followed back; `.followee` is the friend."""
    return (
        following_of(user, user)
        .filter(Exists(Follow.objects.filter(follower=OuterRef("followee_id"), followee=user)))
    )


def followed_artists(user, viewer) -> list:
    """The musicians `user` follows, newest follow first (listener profiles)."""
    rows = following_of(user, viewer).filter(followee__role=Role.MUSICIAN)
    return [(row.followee, row.is_following) for row in rows[:FOLLOWED_ARTISTS_LIMIT]]


def popular_songs(musician, viewer, limit: int = POPULAR_SONGS_LIMIT) -> list[Song]:
    """
    The musician's most played published songs, all time, under the FR-36 play rule.
    `is_liked` says whether `viewer` likes the song (the heart on each row).
    """
    liked = (
        Exists(SongLike.objects.filter(user=viewer, song=OuterRef("pk")))
        if viewer.is_authenticated
        else Value(False, output_field=BooleanField())
    )
    return list(
        Song.objects.filter(artist=musician, is_published=True)
        .select_related("artist", "album")
        .annotate(
            play_count=Count("listening_events", filter=counted_play("listening_events__")),
            is_liked=liked,
        )
        .order_by("-play_count", "-created_at")[:limit]
    )


def albums(musician, viewer) -> QuerySet[Album]:
    """
    The albums `viewer` may see (at least one visible song, as in the catalogue), newest
    release first; albums without a release date last.
    """
    return Album.objects.visible_to(viewer).filter(artist=musician).order_by(
        F("release_date").desc(nulls_last=True), "-created_at"
    )


def recently_played_songs(user) -> list[Song]:
    """Reuses Efe Arda's discovery query (WBS-7.3) so both pages agree."""
    return recently_played(user)
