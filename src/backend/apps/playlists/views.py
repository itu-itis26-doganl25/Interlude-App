"""
Playlist rules (WBS-8.3, FR-47, FR-48). Enforced server-side. Every action needs a
logged-in user (NFR-02: only registration and login are public); anonymous → 401.

| Action                            | Owner | Other logged-in user             |
|-----------------------------------|-------|----------------------------------|
| List own, create                  | yes   | no                               |
| Retrieve                          | yes   | only if public, else 404         |
| Rename, visibility toggles, delete| yes   | no (404, existence is not shown) |
| Add / remove songs, add an album  | yes   | no (404)                         |
| A user's displayed playlists      | yes   | yes                              |

Visibility: private (default) → public (anyone logged in can open and save it,
e.g. from a link) → public and shown on the profile (FR-48).
"""

from django.db import transaction
from django.db.models import Count, F, Prefetch, Q, QuerySet
from django.shortcuts import get_object_or_404
from drf_spectacular.utils import extend_schema
from rest_framework import status, viewsets
from rest_framework.decorators import action
from rest_framework.parsers import FormParser, JSONParser, MultiPartParser
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response

from apps.catalogue.models import Song, SongLike
from apps.catalogue.pagination import CataloguePagination

from . import services
from .models import Playlist, PlaylistItem
from .serializers import (
    AddAlbumResultSerializer,
    AddAlbumSerializer,
    AddSongSerializer,
    PlaylistDetailSerializer,
    PlaylistItemSerializer,
    PlaylistSerializer,
)


class PlaylistViewSet(viewsets.ModelViewSet):
    http_method_names = ["get", "post", "patch", "delete", "head", "options"]
    permission_classes = [IsAuthenticated]
    # Multipart for create/update with a cover picture; JSON for everything else.
    parser_classes = [JSONParser, MultiPartParser, FormParser]
    # 20 per page as before; `?page_size=` (up to 100) lets My library load 10 at a time.
    pagination_class = CataloguePagination

    def get_queryset(self) -> QuerySet[Playlist]:
        if getattr(self, "swagger_fake_view", False):  # OpenAPI schema generation
            return Playlist.objects.none()
        user = self.request.user
        qs = (
            Playlist.objects.select_related("owner")
            .annotate(item_count=Count("items"))
            # Meta.ordering is dropped on aggregated queries; keep pagination stable.
            .order_by("-created_at", "-id")
        )
        if self.action == "for_user":
            return qs.filter(is_displayed=True)
        if self.action == "retrieve":
            items = PlaylistItem.objects.select_related("song__artist", "song__album")
            qs = qs.prefetch_related(Prefetch("items", queryset=items))
            return qs.filter(Q(is_public=True) | Q(owner=user))
        # Listing and every write are limited to the user's own playlists.
        return qs.filter(owner=user)

    def get_serializer_class(self):
        if self.action == "retrieve":
            return PlaylistDetailSerializer
        return PlaylistSerializer

    def perform_create(self, serializer):
        playlist = serializer.save(owner=self.request.user)
        playlist.item_count = 0  # not annotated on a freshly created row

    def perform_destroy(self, instance):
        cover = instance.cover.name if instance.cover else ""
        storage = instance.cover.storage
        instance.delete()
        if cover:
            # Only once the row is really gone: if the transaction rolls back, the file stays.
            transaction.on_commit(lambda: storage.delete(cover))

    def retrieve(self, request: Request, *args, **kwargs) -> Response:
        playlist = self.get_object()
        song_ids = {item.song_id for item in playlist.items.all()}  # prefetched
        playable = set(
            Song.objects.visible_to(request.user)
            .filter(id__in=song_ids)
            .values_list("id", flat=True)
        )
        liked = set(
            SongLike.objects.filter(user=request.user, song_id__in=song_ids)
            .values_list("song_id", flat=True)
        )
        serializer = PlaylistDetailSerializer(
            playlist,
            context={
                **self.get_serializer_context(),
                "playable_song_ids": playable,
                "liked_song_ids": liked,
            },
        )
        return Response(serializer.data)

    @extend_schema(
        summary="Add a song",
        description=(
            "Appends the song. 409 `song_already_in_playlist` when it is already there."
        ),
        request=AddSongSerializer,
        responses={201: PlaylistItemSerializer, 409: None},
    )
    @action(detail=True, methods=["post"], url_path="items")
    def add_song(self, request: Request, pk=None) -> Response:
        playlist = self.get_object()
        serializer = AddSongSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        song = serializer.validated_data["song"]
        item = services.append_song(playlist, song)
        data = PlaylistItemSerializer(
            item, context={"request": request, "playable_song_ids": {song.id}}
        ).data
        return Response(data, status=status.HTTP_201_CREATED)

    @extend_schema(
        summary="Add a whole album",
        description=(
            "Appends the album's songs in track order. Songs already in the playlist "
            "are skipped (`skipped` counts them), so adding an album twice makes no "
            "duplicates. 201 when something was added, 200 when everything was there."
        ),
        request=AddAlbumSerializer,
        responses={200: AddAlbumResultSerializer, 201: AddAlbumResultSerializer},
    )
    @action(detail=True, methods=["post"], url_path="albums")
    def add_album(self, request: Request, pk=None) -> Response:
        playlist = self.get_object()
        serializer = AddAlbumSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        album = serializer.validated_data["album"]
        songs = list(
            Song.objects.visible_to(request.user)
            .filter(album=album)
            .order_by(F("track_number").asc(nulls_last=True), "created_at", "id")
        )
        items, skipped = services.append_new_songs(playlist, songs)
        playable = {item.song_id for item in items}
        data = {
            "added": PlaylistItemSerializer(
                items, many=True, context={"request": request, "playable_song_ids": playable}
            ).data,
            "skipped": skipped,
        }
        code = status.HTTP_201_CREATED if items else status.HTTP_200_OK
        return Response(data, status=code)

    @extend_schema(request=None, responses={204: None})
    @action(detail=True, methods=["delete"], url_path=r"items/(?P<item_id>[0-9]+)")
    def remove_song(self, request: Request, pk=None, item_id=None) -> Response:
        playlist = self.get_object()
        get_object_or_404(PlaylistItem, pk=item_id, playlist=playlist).delete()
        return Response(status=status.HTTP_204_NO_CONTENT)

    @extend_schema(responses=PlaylistSerializer(many=True))
    @action(detail=False, methods=["get"], url_path=r"users/(?P<user_id>[0-9]+)")
    def for_user(self, request: Request, user_id=None) -> Response:
        """Playlists a user chose to show on their public profile (FR-48)."""
        queryset = self.get_queryset().filter(owner_id=user_id)
        page = self.paginate_queryset(queryset)
        serializer = PlaylistSerializer(page, many=True, context=self.get_serializer_context())
        return self.get_paginated_response(serializer.data)
