"""
Library API: everything a listener keeps, in one place (mobile "Your Library"
screen, web library pages). Logged-in users only; each user sees only their own.

    GET    /api/library/                      overview: every section, top `limit` + count
    GET    /api/library/songs/                liked songs (paginated)
    GET    /api/library/albums/               saved albums (paginated)
    GET    /api/library/albums/<id>/          {"saved": bool, "can_save": bool}
    POST   /api/library/albums/<id>/          save an album     (201 new, 200 already saved)
    DELETE /api/library/albums/<id>/          unsave an album   (200, also if never saved)
    GET    /api/library/playlists/            saved playlists of other people (paginated)
    GET    /api/library/playlists/<id>/       {"saved": bool, "can_save": bool}
    POST   /api/library/playlists/<id>/       save someone else's playlist
    DELETE /api/library/playlists/<id>/       unsave a playlist
    GET    /api/library/artist-playlists/     saved "All about <artist>" playlists (paginated)
    GET, POST, DELETE /api/library/artist-playlists/<artist id>/   the same three calls

The lists take `?ordering=recent` (newest like / save first, the default),
`title` or `artist`. Own playlists (/api/playlists/) and followed artists
(/api/profiles/<my id>/following/) have their own endpoints.
"""
from django.http import Http404
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import OpenApiParameter, extend_schema, extend_schema_view
from rest_framework import generics, status
from rest_framework.exceptions import ValidationError
from rest_framework.permissions import IsAuthenticated
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.catalogue.models import Song
from apps.catalogue.pagination import CataloguePagination
from apps.catalogue.search import visible_albums
from apps.catalogue.serializers import SongSerializer
from apps.playlists.models import Playlist
from apps.playlists.serializers import PlaylistSerializer
from apps.profiles.serializers import person_card

from . import services
from .models import SavedAlbum, SavedArtistPlaylist, SavedPlaylist
from .serializers import (
    LibraryOverviewSerializer,
    OverviewQuerySerializer,
    SavedAlbumSerializer,
    SavedArtistPlaylistSerializer,
    SavedPlaylistSerializer,
    SaveStateSerializer,
    SaveStatusSerializer,
    SectionQuerySerializer,
)

ORDERING_PARAMETER = OpenApiParameter(
    "ordering",
    str,
    enum=list(services.ORDERINGS),
    description=(
        "`recent`: newest like / save first (default). `title`: A to Z. "
        "`artist`: by artist A to Z (a playlist's owner), then title."
    ),
)


def section(queryset, limit: int, serialize) -> dict:
    return {"count": queryset.count(), "results": serialize(list(queryset[:limit]))}


@extend_schema(tags=["library"])
class LibraryView(APIView):
    permission_classes = [IsAuthenticated]

    @extend_schema(
        summary="Your library: every section at once",
        parameters=[OverviewQuerySerializer],
        responses=LibraryOverviewSerializer,
    )
    def get(self, request):
        query = OverviewQuerySerializer(data=request.query_params)
        query.is_valid(raise_exception=True)
        limit = query.validated_data["limit"]
        user, context = request.user, {"request": request}

        def many(serializer_class):
            return lambda rows: serializer_class(rows, many=True, context=context).data

        def artists(rows):
            return [person_card(row.followee, row.is_following, request) for row in rows]

        return Response({
            "liked_songs": section(services.liked_songs(user), limit, many(SongSerializer)),
            "saved_albums": section(
                services.saved_albums(user), limit, many(SavedAlbumSerializer)
            ),
            "followed_artists": section(services.followed_artists(user), limit, artists),
            "playlists": section(services.own_playlists(user), limit, many(PlaylistSerializer)),
            "saved_playlists": section(
                services.saved_playlists(user), limit, many(SavedPlaylistSerializer)
            ),
            "saved_artist_playlists": section(
                services.saved_artist_playlists(user), limit, many(SavedArtistPlaylistSerializer)
            ),
        })


class SaveToggleView(APIView):
    """GET tells whether it is saved, POST saves, DELETE unsaves; all idempotent."""

    permission_classes = [IsAuthenticated]
    model = None  # SavedAlbum, SavedPlaylist or SavedArtistPlaylist
    field = ""  # "album", "playlist" or "artist"

    def target(self, request, pk):
        raise NotImplementedError

    def get(self, request, pk):
        # Both false for unknown or hidden items, so nothing about them leaks.
        can_save = self.target_or_none(request, pk) is not None
        saved = can_save and self.model.objects.filter(
            user=request.user, **{f"{self.field}_id": pk}
        ).exists()
        return Response(SaveStateSerializer({"saved": saved, "can_save": can_save}).data)

    def target_or_none(self, request, pk):
        try:
            return self.target(request, pk)
        except (Http404, ValidationError):
            return None

    def post(self, request, pk):
        item = self.target(request, pk)
        _, created = self.model.objects.get_or_create(user=request.user, **{self.field: item})
        code = status.HTTP_201_CREATED if created else status.HTTP_200_OK
        return Response(SaveStatusSerializer({"saved": True}).data, status=code)

    def delete(self, request, pk):
        # No visibility check: an item that was hidden since can still be removed.
        self.model.objects.filter(user=request.user, **{f"{self.field}_id": pk}).delete()
        return Response(SaveStatusSerializer({"saved": False}).data)


@extend_schema_view(
    get=extend_schema(summary="Is this album in your library?", responses=SaveStateSerializer),
    post=extend_schema(
        summary="Save an album to your library",
        request=None,
        responses={200: SaveStatusSerializer, 201: SaveStatusSerializer},
    ),
    delete=extend_schema(
        summary="Remove an album from your library",
        request=None,
        responses={200: SaveStatusSerializer},
    ),
)
@extend_schema(tags=["library"])
class SavedAlbumView(SaveToggleView):
    model = SavedAlbum
    field = "album"

    def target(self, request, pk):
        # Albums with no song this user may see are 404, like in search.
        return get_object_or_404(visible_albums(request.user), pk=pk)


@extend_schema_view(
    get=extend_schema(
        summary="Is this playlist in your library?", responses=SaveStateSerializer
    ),
    post=extend_schema(
        summary="Save someone else's playlist to your library",
        description=(
            "Only public playlists of active users can be saved; private ones are 404. "
            "Your own playlists are already in your library (400)."
        ),
        request=None,
        responses={200: SaveStatusSerializer, 201: SaveStatusSerializer},
    ),
    delete=extend_schema(
        summary="Remove a saved playlist from your library",
        request=None,
        responses={200: SaveStatusSerializer},
    ),
)
@extend_schema(tags=["library"])
class SavedPlaylistView(SaveToggleView):
    model = SavedPlaylist
    field = "playlist"

    def target(self, request, pk):
        if Playlist.objects.filter(pk=pk, owner=request.user).exists():
            raise ValidationError(
                {"playlist": ["This is your own playlist; it is already in your library."]}
            )
        return get_object_or_404(services.savable_playlists(request.user), pk=pk)


@extend_schema_view(
    get=extend_schema(
        summary="Is this artist's \"All about\" playlist in your library?",
        responses=SaveStateSerializer,
    ),
    post=extend_schema(
        summary="Save an artist's \"All about\" playlist to your library",
        description="404 for an artist with no published song or a deactivated account.",
        request=None,
        responses={200: SaveStatusSerializer, 201: SaveStatusSerializer},
    ),
    delete=extend_schema(
        summary="Remove an artist's \"All about\" playlist from your library",
        request=None,
        responses={200: SaveStatusSerializer},
    ),
)
@extend_schema(tags=["library"])
class SavedArtistPlaylistView(SaveToggleView):
    model = SavedArtistPlaylist
    field = "artist"

    def target(self, request, pk):
        return get_object_or_404(services.artist_playlists(), pk=pk)


class SectionListView(generics.ListAPIView):
    """One library section, paginated, in the `?ordering=` asked for (400 if unknown)."""

    permission_classes = [IsAuthenticated]
    pagination_class = CataloguePagination
    empty = None  # a queryset of the model, for OpenAPI schema generation

    def build(self, user, ordering: str):
        raise NotImplementedError

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):  # OpenAPI schema generation
            return self.empty
        query = SectionQuerySerializer(data=self.request.query_params)
        query.is_valid(raise_exception=True)
        return self.build(self.request.user, query.validated_data["ordering"])


@extend_schema_view(
    get=extend_schema(summary="Songs you liked", parameters=[ORDERING_PARAMETER])
)
@extend_schema(tags=["library"])
class LikedSongListView(SectionListView):
    serializer_class = SongSerializer
    empty = Song.objects.none()

    def build(self, user, ordering):
        return services.liked_songs(user, ordering)


@extend_schema_view(
    get=extend_schema(summary="Albums you saved", parameters=[ORDERING_PARAMETER])
)
@extend_schema(tags=["library"])
class SavedAlbumListView(SectionListView):
    serializer_class = SavedAlbumSerializer
    empty = SavedAlbum.objects.none()

    def build(self, user, ordering):
        return services.saved_albums(user, ordering)


@extend_schema_view(
    get=extend_schema(
        summary="Other people's playlists you saved", parameters=[ORDERING_PARAMETER]
    )
)
@extend_schema(tags=["library"])
class SavedPlaylistListView(SectionListView):
    serializer_class = SavedPlaylistSerializer
    empty = SavedPlaylist.objects.none()

    def build(self, user, ordering):
        return services.saved_playlists(user, ordering)


@extend_schema_view(
    get=extend_schema(
        summary="\"All about\" playlists of artists you saved", parameters=[ORDERING_PARAMETER]
    )
)
@extend_schema(tags=["library"])
class SavedArtistPlaylistListView(SectionListView):
    serializer_class = SavedArtistPlaylistSerializer
    empty = SavedArtistPlaylist.objects.none()

    def build(self, user, ordering):
        return services.saved_artist_playlists(user, ordering)
