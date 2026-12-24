"""
Catalogue API: song and album CRUD (WBS-5.1) with search, filtering, sorting
and pagination (WBS-7.1). Streaming (WBS-8.1) is in streaming.py.
"""
from django.db.models import Count, OuterRef, Prefetch, Q, Subquery
from django_filters.rest_framework import DjangoFilterBackend
from drf_spectacular.utils import extend_schema, extend_schema_view
from rest_framework import serializers, status, viewsets
from rest_framework.decorators import action
from rest_framework.filters import SearchFilter
from rest_framework.permissions import AllowAny, IsAuthenticated
from rest_framework.response import Response

from .filters import AlbumFilter, SongFilter, StableOrderingFilter
from .models import Album, Genre, Song, SongLike
from .pagination import CataloguePagination
from .permissions import IsMusicianToCreate, IsOwnerOrAdmin
from .serializers import (
    AlbumDetailSerializer,
    AlbumSerializer,
    GenreSerializer,
    SongLikeStatusSerializer,
    SongSerializer,
    delete_files_on_commit,
)
from .streaming import StreamAccessSerializer, stream_response


class OwnedMediaViewSet(viewsets.ModelViewSet):
    """Shared behaviour: owner is the logged-in musician; files go with the record."""

    permission_classes = [IsMusicianToCreate, IsOwnerOrAdmin]
    pagination_class = CataloguePagination
    filter_backends = [DjangoFilterBackend, SearchFilter, StableOrderingFilter]
    ordering = ["-created_at"]  # newest first unless ?ordering= is given
    file_fields: tuple[str, ...] = ()

    def perform_create(self, serializer):
        serializer.save(artist=self.request.user)

    def perform_destroy(self, instance):
        names = [getattr(instance, f).name for f in self.file_fields]
        storage = instance._meta.get_field(self.file_fields[0]).storage
        instance.delete()
        delete_files_on_commit(names, storage)

    @action(detail=False, methods=["get"], permission_classes=[IsAuthenticated])
    def mine(self, request):
        """The logged-in musician's own items, drafts included (Studio page)."""
        queryset = self.filter_queryset(self.get_queryset()).filter(artist=request.user)
        page = self.paginate_queryset(queryset)
        serializer = self.get_serializer(page, many=True)
        return self.get_paginated_response(serializer.data)


@extend_schema_view(
    list=extend_schema(summary="List and search songs (published, plus your own drafts)"),
    retrieve=extend_schema(summary="Get a song"),
    create=extend_schema(summary="Upload a song (musicians only)"),
    partial_update=extend_schema(summary="Edit a song's metadata or replace its files"),
    destroy=extend_schema(summary="Delete a song and its files"),
    mine=extend_schema(
        summary="Your songs, including unpublished ones",
        filters=True,
        responses=SongSerializer(many=True),
    ),
    liked=extend_schema(
        summary="Songs you have liked, most recently liked first",
        responses=SongSerializer(many=True),
    ),
)
@extend_schema(tags=["catalogue"])
class SongViewSet(OwnedMediaViewSet):
    serializer_class = SongSerializer
    file_fields = ("audio_file", "cover")
    filterset_class = SongFilter
    search_fields = ["title", "artist__username", "album__title", "genres__name"]
    # ?search=: titles starting with it first, then titles containing it (StableOrderingFilter).
    search_rank_field = "title"
    # play_count: most played first with ?ordering=-play_count ("Most popular").
    ordering_fields = ["created_at", "title", "play_count"]
    # ?ordering=shuffle&seed=N: the catalogue in a random order (StableOrderingFilter).
    allow_shuffle = True

    def get_queryset(self):
        user = self.request.user
        songs = Song.objects.visible_to(user).with_like_info(user)
        if "play_count" in self.request.query_params.get("ordering", ""):
            songs = songs.with_play_count()  # only when sorting by it: it reads every play
        return songs

    @extend_schema(
        methods=["POST"],
        summary="Like a song",
        request=None,
        responses={200: SongLikeStatusSerializer, 201: SongLikeStatusSerializer},
    )
    @extend_schema(
        methods=["DELETE"],
        summary="Remove your like from a song",
        request=None,
        responses={200: SongLikeStatusSerializer},
    )
    @action(detail=True, methods=["post", "delete"], permission_classes=[IsAuthenticated])
    def like(self, request, pk=None):
        """
        POST likes the song, DELETE removes the like. Both are idempotent:
        liking twice keeps one like (200 instead of 201), unliking a song
        you never liked is not an error.
        """
        song = self.get_object()  # 404 for songs this user can't see
        if request.method == "POST":
            if not song.is_published:
                return Response(
                    {"detail": "Only published songs can be liked."},
                    status=status.HTTP_400_BAD_REQUEST,
                )
            _, created = SongLike.objects.get_or_create(user=request.user, song=song)
            code = status.HTTP_201_CREATED if created else status.HTTP_200_OK
        else:
            SongLike.objects.filter(user=request.user, song=song).delete()
            code = status.HTTP_200_OK
        body = {
            "liked": request.method == "POST",
            "like_count": SongLike.objects.filter(song=song).count(),
        }
        return Response(SongLikeStatusSerializer(body).data, status=code)

    @action(
        detail=False,
        methods=["get"],
        permission_classes=[IsAuthenticated],
        filter_backends=[DjangoFilterBackend, SearchFilter],
    )
    def liked(self, request):
        """The logged-in user's liked songs (their "Liked songs" library page)."""
        liked_at = SongLike.objects.filter(user=request.user, song=OuterRef("pk")).values(
            "created_at"
        )[:1]
        queryset = (
            self.filter_queryset(self.get_queryset())
            .filter(likes__user=request.user)
            .annotate(liked_at=Subquery(liked_at))
            .order_by("-liked_at", "-id")
        )
        page = self.paginate_queryset(queryset)
        serializer = self.get_serializer(page, many=True)
        return self.get_paginated_response(serializer.data)

    @extend_schema(
        summary="Stream URL for a song (player)",
        description=(
            "A time-limited URL to play the song from, valid until `expires_at` "
            "(MEDIA_URL_EXPIRY_SECONDS). Call again for a fresh URL when it expires. "
            "Logged-in users only; songs you can't see are 404. A missing audio file "
            "is 404 `audio_unavailable`, unreachable storage is 503 `storage_unavailable`."
        ),
        responses=StreamAccessSerializer,
    )
    @action(detail=True, methods=["get"], permission_classes=[IsAuthenticated])
    def stream(self, request, pk=None):
        """WBS-8.1: see apps/catalogue/streaming.py."""
        song = self.get_object()  # 404 for songs this user can't see
        return stream_response(song, request)

    @extend_schema(
        summary="Genres that have published songs (for browse filters)",
        responses=serializers.ListSerializer(child=serializers.CharField()),
    )
    @action(detail=False, methods=["get"], pagination_class=None, filter_backends=[])
    def genres(self, request):
        genres = (
            Genre.objects.filter(songs__is_published=True)
            .order_by("name")
            .values_list("name", flat=True)
            .distinct()
        )
        return Response(list(genres))


@extend_schema_view(
    list=extend_schema(
        summary="Every genre a song can have (for the upload/edit genre picker)",
        description=(
            "The fixed list songs pick their genres from. Send the names in a "
            "song's `genres` field; names not on this list are rejected."
        ),
    ),
    retrieve=extend_schema(summary="Get a genre"),
)
@extend_schema(tags=["catalogue"])
class GenreViewSet(viewsets.ReadOnlyModelViewSet):
    """Read-only for everyone; admins manage the list in the Django admin."""

    queryset = Genre.objects.all()
    serializer_class = GenreSerializer
    permission_classes = [AllowAny]
    pagination_class = None


@extend_schema_view(
    list=extend_schema(summary="List and search albums (with a song you may see)"),
    retrieve=extend_schema(summary="Get an album with its songs"),
    create=extend_schema(summary="Create an album (musicians only)"),
    partial_update=extend_schema(summary="Edit an album"),
    destroy=extend_schema(summary="Delete an album (its songs are kept)"),
    mine=extend_schema(
        summary="Your albums", filters=True, responses=AlbumSerializer(many=True)
    ),
)
@extend_schema(tags=["catalogue"])
class AlbumViewSet(OwnedMediaViewSet):
    file_fields = ("cover",)
    filterset_class = AlbumFilter
    search_fields = ["title", "artist__username"]
    ordering_fields = ["created_at", "title", "release_date"]

    def get_queryset(self):
        user = self.request.user
        # Reading: only albums with a song this user may see; a musician can also open
        # their own empty ones. Studio's list (`mine`) and editing are limited to the
        # owner elsewhere, so they work on every album, drafts and empty ones included.
        albums = Album.objects.all()
        if self.action == "list":
            albums = albums.visible_to(user)
        elif self.action == "retrieve":
            albums = albums.visible_or_own(user)
        queryset = (
            albums.select_related("artist")
            .annotate(song_count=Count("songs", filter=Q(songs__is_published=True)))
            # Meta.ordering is ignored in aggregate queries, so order explicitly
            .order_by("-created_at", "-id")
        )
        if self.action == "retrieve":
            visible_songs = (
                Song.objects.visible_to(user)
                .with_like_info(user)
                .order_by("track_number", "created_at")
            )
            queryset = queryset.prefetch_related(
                Prefetch("songs", queryset=visible_songs, to_attr="visible_songs")
            )
        return queryset

    def get_serializer_class(self):
        return AlbumDetailSerializer if self.action == "retrieve" else AlbumSerializer
