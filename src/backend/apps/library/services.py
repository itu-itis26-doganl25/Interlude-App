"""
What a user's library holds. Every section only shows what the user may still
see, so an album whose songs were unpublished or a playlist its owner hid
drops out (its save is kept and it returns if it becomes visible again).
"""
from django.db.models import Count, OuterRef, Q, QuerySet, Subquery
from django.db.models.functions import Lower

from apps.accounts.models import Role, User
from apps.catalogue.models import Album, Song, SongLike
from apps.catalogue.search import visible_albums
from apps.playlists.models import Playlist
from apps.profiles.services import following_of

from .models import SavedAlbum, SavedArtistPlaylist, SavedPlaylist

# ?ordering= of the section lists. "recent" is when the user liked / saved the item;
# "artist" is the song's or album's artist, and a playlist's owner. Ties: title, id.
ORDERINGS = ("recent", "title", "artist")


def _ordered(queryset, ordering: str, added: str, title: str, artist: str):
    if ordering == "title":
        return queryset.order_by(Lower(title), "id")
    if ordering == "artist":
        return queryset.order_by(Lower(artist), Lower(title), "id")
    return queryset.order_by(f"-{added}", "-id")


def _saved_at(model, field: str, user):
    """When `user` saved the row's item; NULL when they did not."""
    rows = model.objects.filter(user=user, **{field: OuterRef("pk")})
    return Subquery(rows.values("created_at")[:1])


def liked_songs(user, ordering: str = "recent") -> QuerySet[Song]:
    """Same list as GET /api/catalogue/songs/liked/ (newest like first by default)."""
    songs = (
        Song.objects.visible_to(user)
        .with_like_info(user)
        .annotate(liked_at=_saved_at(SongLike, "song", user))
        .filter(liked_at__isnull=False)
    )
    return _ordered(songs, ordering, "liked_at", "title", "artist__username")


def saved_albums(user, ordering: str = "recent") -> QuerySet[Album]:
    albums = (
        visible_albums(user)
        .select_related("artist")
        .annotate(
            saved_at=_saved_at(SavedAlbum, "album", user),
            song_count=Count("songs", filter=Q(songs__is_published=True)),
        )
        .filter(saved_at__isnull=False)
    )
    return _ordered(albums, ordering, "saved_at", "title", "artist__username")


def savable_playlists(user) -> QuerySet[Playlist]:
    """Other people's playlists the user may open: public, with an active owner."""
    return Playlist.objects.filter(is_public=True, owner__is_active=True).exclude(owner=user)


def saved_playlists(user, ordering: str = "recent") -> QuerySet[Playlist]:
    playlists = (
        savable_playlists(user)
        .select_related("owner")
        .annotate(
            saved_at=_saved_at(SavedPlaylist, "playlist", user),
            item_count=Count("items"),
        )
        .filter(saved_at__isnull=False)
    )
    return _ordered(playlists, ordering, "saved_at", "name", "owner__username")


def artist_playlists() -> QuerySet[User]:
    """Musicians with an "All about" playlist: active, with at least one published song."""
    return (
        User.objects.musicians()
        .filter(is_active=True)
        .annotate(song_count=Count("songs", filter=Q(songs__is_published=True)))
        .filter(song_count__gt=0)
    )


def saved_artist_playlists(user, ordering: str = "recent") -> QuerySet[User]:
    artists = (
        artist_playlists()
        .annotate(saved_at=_saved_at(SavedArtistPlaylist, "artist", user))
        .filter(saved_at__isnull=False)
    )
    return _ordered(artists, ordering, "saved_at", "display_name", "username")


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
