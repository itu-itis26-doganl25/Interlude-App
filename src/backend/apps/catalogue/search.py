"""
Combined search (WBS-7.1): one endpoint for the whole search page.

Overview: the best matches of every section in one request.

    GET /api/catalogue/search/?q=blue&limit=5

    Sections: songs, albums, artists (musicians), rooms (live public rooms)
    and users (listener profiles). Each holds the top `limit` matches plus the
    total `count`.

One section, paginated: the "See all" pages and the user search screens.

    GET /api/catalogue/search/?q=blue&type=users&page=2&page_size=20

    Returns the usual page-number shape {count, next, previous, results}.
    User search (WBS-4.7, web and mobile) uses type=users; follow state is
    added to user results once the Follow API (WBS-4.3) exists.

Matching works like the list endpoints' ?search=: every word must appear
(case-insensitive) in at least one of the section's fields. Matches whose
name starts with the query come first.
"""
from functools import reduce
from operator import and_, or_

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models import Case, Count, IntegerField, Q, Value, When
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from apps.rooms.models import Room
from apps.rooms.serializers import RoomSongSerializer, RoomUserSerializer

from .models import Album, Song
from .pagination import CataloguePagination
from .serializers import ArtistSerializer

User = get_user_model()

DEFAULT_LIMIT = 5
MAX_LIMIT = 20
MAX_QUERY_LENGTH = 100


def matches(query: str, fields: list[str]) -> Q:
    """Every word must match at least one field (same rule as DRF's SearchFilter)."""
    words = query.split()
    per_word = [reduce(or_, (Q(**{f"{f}__icontains": w}) for f in fields)) for w in words]
    return reduce(and_, per_word)


def starts_first(field: str, query: str) -> Case:
    """0 for names that start with the query, 1 otherwise; used to rank results."""
    return Case(
        When(**{f"{field}__istartswith": query}, then=Value(0)),
        default=Value(1),
        output_field=IntegerField(),
    )


# --------------------------------------------------------------------------
# Compact result shapes (enough for a result row; details come from the
# song/album/artist endpoints)
# --------------------------------------------------------------------------
class SongResultSerializer(serializers.ModelSerializer):
    artist = ArtistSerializer(read_only=True)
    album_title = serializers.CharField(source="album.title", read_only=True, default=None)

    class Meta:
        model = Song
        fields = [
            "id",
            "title",
            "artist",
            "album",
            "album_title",
            "genre",
            "cover",
            "duration_seconds",
        ]
        read_only_fields = fields


class AlbumResultSerializer(serializers.ModelSerializer):
    artist = ArtistSerializer(read_only=True)
    song_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = Album
        fields = ["id", "title", "artist", "cover", "release_date", "song_count"]
        read_only_fields = fields


class ArtistResultSerializer(serializers.ModelSerializer):
    song_count = serializers.IntegerField(read_only=True)

    class Meta:
        model = User
        fields = ["id", "username", "song_count"]
        read_only_fields = fields


class UserResultSerializer(serializers.ModelSerializer):
    """Public fields only: never email, names or anything else from the account."""

    class Meta:
        model = User
        fields = ["id", "username"]
        read_only_fields = fields


class RoomResultSerializer(serializers.ModelSerializer):
    """A row in the "Live rooms" section; same fields as the room list, minus access settings."""

    host = RoomUserSerializer(read_only=True)
    current_song = RoomSongSerializer(read_only=True, allow_null=True)
    participant_count = serializers.IntegerField(read_only=True)
    capacity = serializers.SerializerMethodField()

    class Meta:
        model = Room
        fields = ["id", "name", "host", "participant_count", "capacity", "current_song"]
        read_only_fields = fields

    def get_capacity(self, room) -> int:
        return settings.ROOM_CAPACITY


class SongSection(serializers.Serializer):
    count = serializers.IntegerField()
    results = SongResultSerializer(many=True)


class AlbumSection(serializers.Serializer):
    count = serializers.IntegerField()
    results = AlbumResultSerializer(many=True)


class ArtistSection(serializers.Serializer):
    count = serializers.IntegerField()
    results = ArtistResultSerializer(many=True)


class RoomSection(serializers.Serializer):
    count = serializers.IntegerField()
    results = RoomResultSerializer(many=True)


class UserSection(serializers.Serializer):
    count = serializers.IntegerField()
    results = UserResultSerializer(many=True)


class CombinedSearchResponse(serializers.Serializer):
    query = serializers.CharField()
    songs = SongSection()
    albums = AlbumSection()
    artists = ArtistSection()
    rooms = RoomSection()
    users = UserSection()


# --------------------------------------------------------------------------
# Sections: one query per section, shared by the overview and type=<section>
# --------------------------------------------------------------------------
def search_songs(query, user):
    return (
        Song.objects.visible_to(user)
        .filter(matches(query, ["title", "artist__username", "album__title", "genre"]))
        .annotate(rank=starts_first("title", query))
        .order_by("rank", "title", "id")
    )


def search_albums(query, user):
    return (
        Album.objects.select_related("artist")
        .filter(matches(query, ["title", "artist__username"]))
        .annotate(
            song_count=Count("songs", filter=Q(songs__is_published=True)),
            rank=starts_first("title", query),
        )
        .order_by("rank", "title", "id")
    )


def search_artists(query, user):
    return (
        User.objects.musicians()
        .filter(is_active=True)
        .filter(matches(query, ["username"]))
        .annotate(
            song_count=Count("songs", filter=Q(songs__is_published=True)),
            rank=starts_first("username", query),
        )
        .order_by("rank", "-song_count", "username", "id")
    )


def search_rooms(query, user):
    """
    Live public rooms only: private rooms never show up in lists or search
    (FR-50). Like the room list, rooms are for logged-in users only.
    """
    if not user.is_authenticated:
        return Room.objects.none()
    return (
        Room.objects.filter(is_active=True, is_private=False)
        .filter(matches(query, ["name"]))
        .select_related("host", "current_song")
        .annotate(
            participant_count=Count("participants"),
            rank=starts_first("name", query),
        )
        .order_by("rank", "-participant_count", "-created_at", "-id")
    )


def search_users(query, user):
    """Listener profiles (musicians are in "artists"; admins and deactivated accounts hidden)."""
    return (
        User.objects.listeners()
        .filter(is_active=True)
        .filter(matches(query, ["username"]))
        .annotate(rank=starts_first("username", query))
        .order_by("rank", "username", "id")
    )


# Response key -> (query, row serializer). Dict order is the response order.
SECTIONS = {
    "songs": (search_songs, SongResultSerializer),
    "albums": (search_albums, AlbumResultSerializer),
    "artists": (search_artists, ArtistResultSerializer),
    "rooms": (search_rooms, RoomResultSerializer),
    "users": (search_users, UserResultSerializer),
}


class CombinedSearchParams(serializers.Serializer):
    q = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=MAX_QUERY_LENGTH,
        trim_whitespace=True,
    )
    limit = serializers.IntegerField(
        required=False, default=DEFAULT_LIMIT, min_value=1, max_value=MAX_LIMIT
    )
    type = serializers.ChoiceField(choices=list(SECTIONS), required=False)


# --------------------------------------------------------------------------
# View
# --------------------------------------------------------------------------
class CombinedSearchView(APIView):
    permission_classes = [AllowAny]
    pagination_class = CataloguePagination

    @extend_schema(
        tags=["catalogue"],
        summary="Search songs, albums, artists, live rooms and users (search page)",
        description=(
            "Without `type`: the top `limit` matches of every section. With `type`: "
            "only that section, paginated ({count, next, previous, results})."
        ),
        parameters=[
            OpenApiParameter("q", str, description="Search text. Empty returns no results."),
            OpenApiParameter(
                "limit", int, description=f"Results per section, 1–{MAX_LIMIT} "
                f"(default {DEFAULT_LIMIT}). Ignored with `type`."
            ),
            OpenApiParameter(
                "type", str, enum=list(SECTIONS),
                description="Return only this section, paginated.",
            ),
            OpenApiParameter("page", int, description="Page number (with `type`)."),
            OpenApiParameter(
                "page_size", int, description="Results per page (with `type`), up to 100."
            ),
        ],
        responses=CombinedSearchResponse,
    )
    def get(self, request):
        params = CombinedSearchParams(data=request.query_params)
        params.is_valid(raise_exception=True)
        query = params.validated_data["q"]
        section = params.validated_data.get("type")
        context = {"request": request}

        if section:
            build, serializer_class = SECTIONS[section]
            # An empty search gives an empty page, like the overview.
            queryset = build(query, request.user) if query else []
            paginator = self.pagination_class()
            page = paginator.paginate_queryset(queryset, request, view=self)
            data = serializer_class(page, many=True, context=context).data
            return paginator.get_paginated_response(data)

        limit = params.validated_data["limit"]
        body = {"query": query}
        for key, (build, serializer_class) in SECTIONS.items():
            if not query:
                body[key] = {"count": 0, "results": []}
                continue
            queryset = build(query, request.user)
            body[key] = {
                "count": queryset.count(),
                "results": serializer_class(queryset[:limit], many=True, context=context).data,
            }
        return Response(body)
