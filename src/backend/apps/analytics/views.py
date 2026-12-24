from datetime import timedelta

from django.db import IntegrityError, transaction
from django.shortcuts import get_object_or_404
from django.utils import timezone
from drf_spectacular.utils import OpenApiResponse, extend_schema
from rest_framework import generics, status
from rest_framework.exceptions import PermissionDenied
from rest_framework.pagination import CursorPagination
from rest_framework.permissions import IsAuthenticated
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.throttling import UserRateThrottle
from rest_framework.views import APIView

from apps.accounts.permissions import IsMusician
from apps.catalogue.models import Song

from . import discovery, listener_stats, recommendations, services
from .models import ListeningEvent
from .serializers import (
    BrowseFeedSerializer,
    DashboardSerializer,
    DiscoverySongSerializer,
    HistoryItemSerializer,
    ListenerStatsQuerySerializer,
    ListenerStatsSerializer,
    ListeningEventSerializer,
    PopularGenreSerializer,
    SongStatsSerializer,
    StatsQuerySerializer,
    StudioQuerySerializer,
    StudioSerializer,
    UpNextQuerySerializer,
)


class ListeningEventThrottle(UserRateThrottle):
    """Caps event spam that would inflate play counts; generous for normal playback."""

    scope = "listening_events"
    rate = "120/min"


class ListeningEventCreateView(APIView):
    """UC-15: players report play start, skip and completion events."""

    permission_classes = [IsAuthenticated]
    throttle_classes = [ListeningEventThrottle]

    @extend_schema(
        request=ListeningEventSerializer,
        responses={
            201: ListeningEventSerializer,
            200: OpenApiResponse(
                ListeningEventSerializer, description="Retried event; already stored."
            ),
        },
    )
    def post(self, request: Request) -> Response:
        serializer = ListeningEventSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)
        client_event_id = serializer.validated_data["client_event_id"]

        existing = ListeningEvent.objects.filter(
            user=request.user, client_event_id=client_event_id
        ).first()
        if existing:
            return Response(ListeningEventSerializer(existing).data, status=status.HTTP_200_OK)

        try:
            with transaction.atomic():
                event = serializer.save(user=request.user)
        except IntegrityError:
            # A concurrent retry stored the same event first.
            event = ListeningEvent.objects.get(user=request.user, client_event_id=client_event_id)
            return Response(ListeningEventSerializer(event).data, status=status.HTTP_200_OK)
        return Response(ListeningEventSerializer(event).data, status=status.HTTP_201_CREATED)


def _range_payload(query: dict) -> dict:
    return {
        "start": query["start"],
        "end": query["end"],
        "interval": query["interval"].value,
        "tz": timezone.get_current_timezone_name(),
    }


class DashboardView(APIView):
    """UC-16 / FR-37: aggregated statistics for the requesting musician's own tracks."""

    permission_classes = [IsMusician]

    @extend_schema(parameters=[StatsQuerySerializer], responses=DashboardSerializer)
    def get(self, request: Request) -> Response:
        query_serializer = StatsQuerySerializer(data=request.query_params)
        query_serializer.is_valid(raise_exception=True)
        query = query_serializer.validated_data
        start, end, interval = query["start"], query["end"], query["interval"]

        songs = Song.objects.filter(artist=request.user)
        stats = services.track_stats(songs, start, end)
        payload = {
            "range": _range_payload(query),
            "total_plays": sum(s.plays for s in stats),
            "total_likes": sum(s.likes for s in stats),
            "tracks": stats,
            "top_tracks": services.top_tracks(stats),
            "plays_over_time": services.plays_over_time(songs, start, end, interval),
        }
        return Response(DashboardSerializer(payload).data)


class SongStatsView(APIView):
    """FR-39: statistics for one track; only its own musician may read them."""

    permission_classes = [IsMusician]

    @extend_schema(parameters=[StatsQuerySerializer], responses=SongStatsSerializer)
    def get(self, request: Request, song_id: int) -> Response:
        # Drafts the user cannot see are 404, so their existence is not revealed;
        # another musician's published track is 403 as FR-39 specifies.
        song = get_object_or_404(Song.objects.visible_to(request.user), pk=song_id)
        if song.artist_id != request.user.id:
            raise PermissionDenied("You can only view statistics for your own tracks.")

        query_serializer = StatsQuerySerializer(data=request.query_params)
        query_serializer.is_valid(raise_exception=True)
        query = query_serializer.validated_data
        start, end, interval = query["start"], query["end"], query["interval"]

        songs = Song.objects.filter(pk=song.pk)
        payload = {
            "range": _range_payload(query),
            "track": services.track_stats(songs, start, end)[0],
            "plays_over_time": services.plays_over_time(songs, start, end, interval),
        }
        return Response(SongStatsSerializer(payload).data)


class StudioView(APIView):
    """
    WBS-12.2 Studio figures (mobile Studio screen, web dashboard): plays, unique
    listeners, listening time, completion and skip rate, room vs solo plays and likes
    for the requester's own tracks, plus the requester's new followers, each with the
    previous period of the same length.
    """

    permission_classes = [IsMusician]

    @extend_schema(parameters=[StudioQuerySerializer], responses=StudioSerializer)
    def get(self, request: Request) -> Response:
        query_serializer = StudioQuerySerializer(data=request.query_params)
        query_serializer.is_valid(raise_exception=True)
        name = query_serializer.validated_data["range"]
        days = services.STUDIO_RANGE_DAYS[name]

        end = timezone.localdate()
        start = end - timedelta(days=days - 1)
        previous_end = start - timedelta(days=1)
        previous_start = previous_end - timedelta(days=days - 1)

        songs = Song.objects.filter(artist=request.user)
        current = services.studio_metrics(songs, start, end)
        previous = services.studio_metrics(songs, previous_start, previous_end)
        payload = {
            "range": {
                "name": name,
                "start": start,
                "end": end,
                "previous_start": previous_start,
                "previous_end": previous_end,
                "tz": timezone.get_current_timezone_name(),
            },
            **{
                field: {"value": getattr(current, field), "previous": getattr(previous, field)}
                for field in services.StudioMetrics.__dataclass_fields__
            },
            "new_followers": {
                "value": services.new_followers(request.user, start, end),
                "previous": services.new_followers(request.user, previous_start, previous_end),
            },
        }
        return Response(StudioSerializer(payload).data)


class ListenerStatsView(APIView):
    """
    WBS-12.2 "Your stats": the requester's own plays, listening time and top 5 songs,
    artists, albums and genres. Nobody can ask for another user's figures.
    """

    permission_classes = [IsAuthenticated]

    @extend_schema(parameters=[ListenerStatsQuerySerializer], responses=ListenerStatsSerializer)
    def get(self, request: Request) -> Response:
        query_serializer = ListenerStatsQuerySerializer(data=request.query_params)
        query_serializer.is_valid(raise_exception=True)
        name = query_serializer.validated_data["range"]
        top_songs = query_serializer.validated_data.get("top", listener_stats.LISTENER_TOP_LIMIT)

        end = timezone.localdate()
        start = end - timedelta(days=services.STUDIO_RANGE_DAYS[name] - 1)
        payload = {
            "range": {
                "name": name,
                "start": start,
                "end": end,
                "tz": timezone.get_current_timezone_name(),
            },
            **vars(listener_stats.listener_stats(request.user, start, end, top_songs=top_songs)),
        }
        # The request context makes cover URLs absolute, as in the catalogue.
        return Response(ListenerStatsSerializer(payload, context={"request": request}).data)


class RecentlyPlayedView(APIView):
    """FR-55: the requester's last 10 distinct playable songs, last played first."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses=DiscoverySongSerializer(many=True))
    def get(self, request: Request) -> Response:
        songs = discovery.recently_played(request.user)
        return Response(
            DiscoverySongSerializer(songs, many=True, context={"request": request}).data
        )


class TrendingView(APIView):
    """FR-56: "Trending this week" — top 10 published songs by plays in the last 7 days."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses=DiscoverySongSerializer(many=True))
    def get(self, request: Request) -> Response:
        return Response(DiscoverySongSerializer(discovery.trending(), many=True).data)


class PopularGenresView(APIView):
    """
    Search page default: up to 12 genres, most played in the last 30 days first.
    Only the order reflects plays; the numbers are not returned (FR-39).
    """

    permission_classes = [IsAuthenticated]

    @extend_schema(responses=PopularGenreSerializer(many=True))
    def get(self, request: Request) -> Response:
        return Response(PopularGenreSerializer(discovery.popular_genres(), many=True).data)


class HistoryPagination(CursorPagination):
    ordering = ("-created_at", "-id")


class ListeningHistoryView(generics.ListAPIView):
    """WBS-7.3: every listen of the requester, newest first, cursor-paginated."""

    permission_classes = [IsAuthenticated]
    serializer_class = HistoryItemSerializer
    pagination_class = HistoryPagination

    def get_queryset(self):
        if getattr(self, "swagger_fake_view", False):  # OpenAPI schema generation
            return ListeningEvent.objects.none()
        return discovery.history(self.request.user)


class BrowseFeedView(APIView):
    """WBS-7.3: live public rooms, trending this week and new releases in one response."""

    permission_classes = [IsAuthenticated]

    @extend_schema(responses=BrowseFeedSerializer)
    def get(self, request: Request) -> Response:
        feed = {
            "rooms": discovery.live_public_rooms(),
            "trending": discovery.trending(),
            "new_songs": discovery.new_songs(),
            "new_singles": discovery.new_singles(),
            "new_albums": discovery.new_albums(),
        }
        # "user" lets the room serializer show the invite token to a room's host only.
        context = {"request": request, "user": request.user}
        return Response(BrowseFeedSerializer(feed, context=context).data)


class UpNextView(APIView):
    """
    WBS-7.6: up to 10 playable songs to play after the seed, best first (same artist
    and genre, then trending), never the seed or a queued song.
    """

    permission_classes = [IsAuthenticated]

    @extend_schema(parameters=[UpNextQuerySerializer], responses=DiscoverySongSerializer(many=True))
    def get(self, request: Request) -> Response:
        query_serializer = UpNextQuerySerializer(data=request.query_params)
        query_serializer.is_valid(raise_exception=True)
        query = query_serializer.validated_data
        # A seed the user cannot play is 404, so drafts stay hidden.
        # (The seed's genres are read inside the ranking query, so none are prefetched.)
        playable = Song.objects.visible_to(request.user).prefetch_related(None)
        seed = get_object_or_404(playable, pk=query["seed"])
        songs = recommendations.up_next(seed, query["exclude"], query["limit"])
        return Response(DiscoverySongSerializer(songs, many=True).data)
