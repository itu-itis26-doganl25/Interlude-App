"""
What a user's library holds. Every section only shows what the user may still
see, so an album whose songs were unpublished or a playlist its owner hid
drops out (its save is kept and it returns if it becomes visible again).
"""
from django.db.models import Count, OuterRef, Q, QuerySet, Subquery

from apps.accounts.models import Role
from apps.catalogue.models import Album, Song, SongLike
from apps.catalogue.search import visible_albums
from apps.playlists.models import Playlist
from apps.profiles.services import following_of

from .models import SavedAlbum, SavedPlaylist


def _saved_at(model, field: str, user):
    """When `user` saved the row's item; NULL when they did not."""
    rows = model.objects.filter(user=user, **{field: OuterRef("pk")})
    return Subquery(rows.values("created_at")[:1])


def liked_songs(user) -> QuerySet[Song]:
    """Same list and order as GET /api/catalogue/songs/liked/."""
    return (
        Song.objects.visible_to(user)
        .with_like_info(user)
        .annotate(liked_at=_saved_at(SongLike, "song", user))
        .filter(liked_at__isnull=False)
        .order_by("-liked_at", "-id")
    )


def saved_albums(user) -> QuerySet[Album]:
    return (
        visible_albums(user)
        .select_related("artist")
        .annotate(
            saved_at=_saved_at(SavedAlbum, "album", user),
            song_count=Count("songs", filter=Q(songs__is_published=True)),
        )
        .filter(saved_at__isnull=False)
        .order_by("-saved_at", "-id")
    )


def savable_playlists(user) -> QuerySet[Playlist]:
    """Other people's playlists the user may open: shown on an active owner's profile."""
    return Playlist.objects.filter(is_displayed=True, owner__is_active=True).exclude(owner=user)


def saved_playlists(user) -> QuerySet[Playlist]:
    return (
        savable_playlists(user)
        .select_related("owner")
        .annotate(
            saved_at=_saved_at(SavedPlaylist, "playlist", user),
            item_count=Count("items"),
        )
        .filter(saved_at__isnull=False)
        .order_by("-saved_at", "-id")
    )


def own_playlists(user) -> QuerySet[Playlist]:
    """Same list and order as GET /api/playlists/."""
    return (
        Playlist.objects.filter(owner=user)
        .select_related("owner")
        .annotate(item_count=Count("items"))
        .order_by("-created_at", "-id")
    )


def followed_artists(user):
    """Follow rows of the musicians the user follows, newest first; `.followee` is the artist."""
    return following_of(user, user).filter(followee__role=Role.MUSICIAN)
