"""
Combined search (WBS-7.1): one request that returns the best matching songs,
albums, artists and users for the search page.

    GET /api/catalogue/search/?q=blue&limit=5

Each section holds the top `limit` matches plus the total `count`. The
"See all" links use the paginated list endpoints with the same text, e.g.
/api/catalogue/songs/?search=blue.

Matching works like the list endpoints' ?search=: every word must appear
(case-insensitive) in at least one of the section's fields. Matches whose
name starts with the query come first.
"""
from functools import reduce
from operator import and_, or_

from django.contrib.auth import get_user_model
from django.db.models import Case, Count, IntegerField, Q, Value, When
from drf_spectacular.utils import OpenApiParameter, extend_schema
from rest_framework import serializers
from rest_framework.permissions import AllowAny
from rest_framework.response import Response
from rest_framework.views import APIView

from .models import Album, Song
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


class SongSection(serializers.Serializer):
    count = serializers.IntegerField()
    results = SongResultSerializer(many=True)


class AlbumSection(serializers.Serializer):
    count = serializers.IntegerField()
    results = AlbumResultSerializer(many=True)


class ArtistSection(serializers.Serializer):
    count = serializers.IntegerField()
    results = ArtistResultSerializer(many=True)


class UserSection(serializers.Serializer):
    count = serializers.IntegerField()
    results = UserResultSerializer(many=True)


class CombinedSearchResponse(serializers.Serializer):
    query = serializers.CharField()
    songs = SongSection()
    albums = AlbumSection()
    artists = ArtistSection()
    users = UserSection()


class CombinedSearchParams(serializers.Serializer):
    q = serializers.CharField(
        required=False, allow_blank=True, default="", max_length=MAX_QUERY_LENGTH,
        trim_whitespace=True,
    )
    limit = serializers.IntegerField(
        required=False, default=DEFAULT_LIMIT, min_value=1, max_value=MAX_LIMIT
    )


# --------------------------------------------------------------------------
# View
# --------------------------------------------------------------------------
class CombinedSearchView(APIView):
    permission_classes = [AllowAny]

    @extend_schema(
        tags=["catalogue"],
        summary="Search songs, albums, artists and users at once (search page)",
        parameters=[
            OpenApiParameter("q", str, description="Search text. Empty returns no results."),
            OpenApiParameter(
                "limit", int, description=f"Results per section, 1–{MAX_LIMIT} "
                f"(default {DEFAULT_LIMIT})."
            ),
        ],
        responses=CombinedSearchResponse,
    )
    def get(self, request):
        params = CombinedSearchParams(data=request.query_params)
        params.is_valid(raise_exception=True)
        query, limit = params.validated_data["q"], params.validated_data["limit"]

        if not query:
            empty = {"count": 0, "results": []}
            return Response(
                {"query": "", "songs": empty, "albums": empty, "artists": empty, "users": empty}
            )

        songs = (
            Song.objects.visible_to(request.user)
            .filter(matches(query, ["title", "artist__username", "album__title", "genre"]))
            .annotate(rank=starts_first("title", query))
            .order_by("rank", "title", "id")
        )
        albums = (
            Album.objects.select_related("artist")
            .filter(matches(query, ["title", "artist__username"]))
            .annotate(
                song_count=Count("songs", filter=Q(songs__is_published=True)),
                rank=starts_first("title", query),
            )
            .order_by("rank", "title", "id")
        )
        artists = (
            User.objects.musicians()
            .filter(is_active=True)
            .filter(matches(query, ["username"]))
            .annotate(
                song_count=Count("songs", filter=Q(songs__is_published=True)),
                rank=starts_first("username", query),
            )
            .order_by("rank", "-song_count", "username", "id")
        )

        # Listener profiles (musicians are already in "artists"; admins are hidden).
        users = (
            User.objects.listeners()
            .filter(is_active=True)
            .filter(matches(query, ["username"]))
            .annotate(rank=starts_first("username", query))
            .order_by("rank", "username", "id")
        )

        context = {"request": request}
        return Response(
            {
                "query": query,
                "songs": self._section(songs, limit, SongResultSerializer, context),
                "albums": self._section(albums, limit, AlbumResultSerializer, context),
                "artists": self._section(artists, limit, ArtistResultSerializer, context),
                "users": self._section(users, limit, UserResultSerializer, context),
            }
        )

    @staticmethod
    def _section(queryset, limit, serializer_class, context):
        return {
            "count": queryset.count(),
            "results": serializer_class(queryset[:limit], many=True, context=context).data,
        }
