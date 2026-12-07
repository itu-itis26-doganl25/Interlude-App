"""
Combined search (WBS-7.1): one endpoint for the whole search page.

Overview: the best matches of every section in one request.

    GET /api/search/?q=blue&limit=5

    Sections: songs, albums, artists (musicians), rooms (live public rooms)
    and users (listener profiles). Each holds the top `limit` matches plus the
    total `count`.

One section, paginated: the "See all" pages and the user search screens.

    GET /api/search/?q=blue&type=user&page=2&page_size=20

    type is one of song, album, artist, room, user. Returns the usual
    page-number shape {count, next, previous, results}. User search (WBS-4.7,
    web and mobile) uses type=user; follow state is added to user results once
    the Follow API (WBS-4.3) exists.

Matching works like the list endpoints' ?search=: every word must appear
(case-insensitive) in at least one of the section's fields. Exact name
matches come first, then names starting with the query, then the rest.

Visibility: songs go through Song.objects.visible_to (published, plus your
own drafts; admins see all). Albums follow the same rule through their songs.
"""
from functools import reduce
from operator import and_, or_

from django.conf import settings
from django.contrib.auth import get_user_model
from django.db.models import Case, Count, Exists, IntegerField, OuterRef, Q, Value, When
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


def match_rank(field: str, query: str) -> Case:
    """0 for an exact name match, 1 for names starting with the query, 2 otherwise."""
    return Case(
        When(**{f"{field}__iexact": query}, then=Value(0)),
        When(**{f"{field}__istartswith": query}, then=Value(1)),
        default=Value(2),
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
        .annotate(rank=match_rank("title", query))
        .order_by("rank", "title", "id")
    )


def visible_albums(user):
    """
    Albums with at least one song this user may see (same rule as
    Song.objects.visible_to), so an album of drafts is not public.
    """
    albums = Album.objects.all()
    if user.is_authenticated and user.is_platform_admin:
        return albums
    visible_songs = Song.objects.visible_to(user).filter(album=OuterRef("pk"))
    return albums.filter(Exists(visible_songs))


def search_albums(query, user):
    return (
        visible_albums(user)
        .select_related("artist")
        .filter(matches(query, ["title", "artist__username"]))
        .annotate(
            song_count=Count("songs", filter=Q(songs__is_published=True)),
            rank=match_rank("title", query),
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
            rank=match_rank("username", query),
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
            rank=match_rank("name", query),
        )
        .order_by("rank", "-participant_count", "-created_at", "-id")
    )


def search_users(query, user):
    """Listener profiles (musicians are in "artists"; admins and deactivated accounts hidden)."""
    return (
        User.objects.listeners()
        .filter(is_active=True)
        .filter(matches(query, ["username"]))
        .annotate(rank=match_rank("username", query))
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

# ?type= value -> section (singular in the query, plural as response keys)
TYPES = {
    "song": "songs",
    "album": "albums",
    "artist": "artists",
    "room": "rooms",
    "user": "users",
}


class CombinedSearchParams(serializers.Serializer):
    q = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=MAX_QUERY_LENGTH,
        trim_whitespace=True,
    )
    limit = serializers.IntegerField(
        required=False, default=DEFAULT_LIMIT, min_value=1, max_value=MAX_LIMIT
    )
    type = serializers.ChoiceField(choices=list(TYPES), required=False)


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
                "type", str, enum=list(TYPES),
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
        section = TYPES.get(params.validated_data.get("type"))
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
