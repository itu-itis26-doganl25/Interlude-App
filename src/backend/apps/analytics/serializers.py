import re
from datetime import date, timedelta

from django.utils import timezone
from rest_framework import serializers

from apps.catalogue.models import Album, Song
from apps.catalogue.serializers import AlbumSerializer, ArtistSerializer, genre_names_field
from apps.rooms.models import Room
from apps.rooms.serializers import RoomSerializer

from .listener_stats import LISTENER_TOP_SONGS_MAX
from .models import ListeningEvent
from .recommendations import MAX_EXCLUDED_SONGS
from .services import STUDIO_RANGE_DAYS, Interval

# Day-level series are filled with zero buckets, so bound the range to keep
# responses small and fast (NFR-06).
MAX_RANGE_DAYS = 366
DEFAULT_RANGE_DAYS = 30


class ListeningEventSerializer(serializers.ModelSerializer):
    """Write contract for players (web, room, mobile). Never exposes the listener."""

    song = serializers.PrimaryKeyRelatedField(queryset=Song.objects.none())
    # Any existing room, closed ones included: delivery can be delayed (offline sync,
    # FR-53) and the room only sets the context, it does not change any count.
    room = serializers.PrimaryKeyRelatedField(
        queryset=Room.objects.all(), required=False, allow_null=True
    )
    client_event_id = serializers.UUIDField()
    context = serializers.CharField(read_only=True)

    class Meta:
        model = ListeningEvent
        fields = [
            "id",
            "client_event_id",
            "song",
            "event_type",
            "position_seconds",
            "room",
            "context",
            "created_at",
        ]
        read_only_fields = ["id", "context", "created_at"]
        # The (user, client_event_id) constraint is handled in the view so that a
        # retried event returns the stored one instead of a validation error.
        validators: list = []

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get("request")
        if request is not None:
            # Same visibility rule as the catalogue: only songs the user can play.
            self.fields["song"].queryset = Song.objects.visible_to(request.user)

    def validate(self, attrs: dict) -> dict:
        song: Song = attrs["song"]
        position = attrs.get("position_seconds", 0)
        if song.duration_seconds is not None and position > song.duration_seconds:
            raise serializers.ValidationError(
                {"position_seconds": "Position is beyond the end of the track."}
            )
        return attrs


class StatsQuerySerializer(serializers.Serializer):
    """Query params for the dashboard (FR-38). Dates are inclusive, in TIME_ZONE."""

    start = serializers.DateField(required=False)
    end = serializers.DateField(required=False)
    interval = serializers.ChoiceField(
        choices=[i.value for i in Interval], default=Interval.DAY.value
    )

    def validate(self, attrs: dict) -> dict:
        end: date = attrs.get("end") or timezone.localdate()
        start: date = attrs.get("start") or end - timedelta(days=DEFAULT_RANGE_DAYS - 1)
        if start > end:
            raise serializers.ValidationError({"start": "Start date must not be after end date."})
        if (end - start).days + 1 > MAX_RANGE_DAYS:
            raise serializers.ValidationError(
                {"start": f"Range must not exceed {MAX_RANGE_DAYS} days."}
            )
        attrs["start"], attrs["end"] = start, end
        attrs["interval"] = Interval(attrs["interval"])
        return attrs


# --- Response shapes (also the OpenAPI contract for the dashboard UI) --------


class TrackStatsSerializer(serializers.Serializer):
    song_id = serializers.IntegerField()
    title = serializers.CharField()
    plays = serializers.IntegerField()
    skips = serializers.IntegerField()
    completions = serializers.IntegerField()
    likes = serializers.IntegerField(help_text="Likes given in the range that still stand.")


class PlaysPointSerializer(serializers.Serializer):
    period = serializers.DateField(help_text="First day of the day/week/month bucket.")
    plays = serializers.IntegerField()


class RangeSerializer(serializers.Serializer):
    start = serializers.DateField()
    end = serializers.DateField()
    interval = serializers.CharField()
    tz = serializers.CharField(help_text="Time zone the dates and periods are in.")


class DashboardSerializer(serializers.Serializer):
    range = RangeSerializer()
    total_plays = serializers.IntegerField()
    total_likes = serializers.IntegerField(help_text="Likes given in the range that still stand.")
    tracks = TrackStatsSerializer(many=True)
    top_tracks = TrackStatsSerializer(many=True)
    plays_over_time = PlaysPointSerializer(many=True)


class SongStatsSerializer(serializers.Serializer):
    range = RangeSerializer()
    track = TrackStatsSerializer()
    plays_over_time = PlaysPointSerializer(many=True)


class StudioQuerySerializer(serializers.Serializer):
    """Query params for the Studio figures: a rolling range ending today."""

    range = serializers.ChoiceField(choices=list(STUDIO_RANGE_DAYS), default="30d")


class ListenerStatsQuerySerializer(StudioQuerySerializer):
    """Your stats: the range, and how many top songs to list (5 unless asked)."""

    top = serializers.IntegerField(min_value=1, max_value=LISTENER_TOP_SONGS_MAX, required=False)


class StudioRangeSerializer(serializers.Serializer):
    name = serializers.CharField(help_text="7d, 30d or 90d.")
    start = serializers.DateField()
    end = serializers.DateField()
    previous_start = serializers.DateField()
    previous_end = serializers.DateField()
    tz = serializers.CharField(help_text="Time zone the dates are in.")


class CountMetricSerializer(serializers.Serializer):
    value = serializers.IntegerField()
    previous = serializers.IntegerField(help_text="Same figure for the period before.")


class RateMetricSerializer(serializers.Serializer):
    value = serializers.FloatField(allow_null=True, help_text="0-100; null if no listen started.")
    previous = serializers.FloatField(allow_null=True)


class StudioSerializer(serializers.Serializer):
    range = StudioRangeSerializer()
    plays = CountMetricSerializer()
    unique_listeners = CountMetricSerializer()
    listening_seconds = CountMetricSerializer()
    completion_rate = RateMetricSerializer()
    skip_rate = RateMetricSerializer()
    room_plays = CountMetricSerializer()
    solo_plays = CountMetricSerializer()
    likes = CountMetricSerializer()
    new_followers = CountMetricSerializer(
        help_text="Follows gained in the period that still stand, from active accounts."
    )


# Song ids are BigAutoField; larger numbers would overflow in the database query.
MAX_SONG_ID = 2**63 - 1
ASCII_DIGITS = re.compile(r"[0-9]+")


class UpNextQuerySerializer(serializers.Serializer):
    """Query params for up-next recommendations (WBS-7.6)."""

    seed = serializers.IntegerField(
        min_value=1, max_value=MAX_SONG_ID, help_text="The song playing now."
    )
    exclude = serializers.CharField(
        required=False,
        default="",
        help_text="Comma-separated ids of songs already queued (at most 100).",
    )
    limit = serializers.IntegerField(min_value=1, max_value=10, default=10)

    def validate_exclude(self, value: str) -> list[int]:
        parts = [part.strip() for part in value.split(",") if part.strip()]
        if len(parts) > MAX_EXCLUDED_SONGS:
            raise serializers.ValidationError(f"At most {MAX_EXCLUDED_SONGS} song ids.")
        # ASCII digits only: str.isdigit() also accepts e.g. "²", which int() rejects.
        if not all(ASCII_DIGITS.fullmatch(part) for part in parts):
            raise serializers.ValidationError("Use comma-separated song ids.")
        ids = [int(part) for part in parts]
        if not all(1 <= song_id <= MAX_SONG_ID for song_id in ids):
            raise serializers.ValidationError("Song ids must be between 1 and the largest id.")
        return ids


class PopularGenreSerializer(serializers.Serializer):
    """
    A genre on the search page: its name and published song count. The play count
    only sets the order and is never sent (FR-39): for a genre with one song it
    would be that song's plays, which only its musician may see. Same as trending/.
    """

    name = serializers.CharField()
    song_count = serializers.IntegerField()


class DiscoverySongSerializer(serializers.ModelSerializer):
    """Read-only song card for discovery lists (WBS-7.3). Never includes the audio file."""

    artist = ArtistSerializer(read_only=True)
    album_title = serializers.CharField(source="album.title", read_only=True, default=None)
    genres = genre_names_field(read_only=True)

    class Meta:
        model = Song
        fields = [
            "id",
            "title",
            "artist",
            "album",
            "album_title",
            "genres",
            "cover",
            "duration_seconds",
        ]
        read_only_fields = fields


class DiscoverySingleSerializer(DiscoverySongSerializer):
    """A release card with a date so albums and singles can be sorted together."""

    class Meta(DiscoverySongSerializer.Meta):
        fields = DiscoverySongSerializer.Meta.fields + ["created_at"]
        read_only_fields = fields


class ListenerRangeSerializer(serializers.Serializer):
    name = serializers.CharField(help_text="7d, 30d or 90d.")
    start = serializers.DateField()
    end = serializers.DateField()
    tz = serializers.CharField(help_text="Time zone the dates are in.")


class ListenerAlbumSerializer(serializers.ModelSerializer):
    artist = ArtistSerializer(read_only=True)

    class Meta:
        model = Album
        fields = ["id", "title", "artist", "cover"]
        read_only_fields = fields


class TopSongSerializer(serializers.Serializer):
    song = DiscoverySongSerializer(source="item")
    plays = serializers.IntegerField()


class ListenerArtistSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    username = serializers.CharField()
    display_name = serializers.CharField(help_text="Falls back to the username when unset.")


class TopArtistSerializer(serializers.Serializer):
    artist = ListenerArtistSerializer()
    plays = serializers.IntegerField()


class TopAlbumSerializer(serializers.Serializer):
    album = ListenerAlbumSerializer(source="item")
    plays = serializers.IntegerField()


class TopGenreSerializer(serializers.Serializer):
    name = serializers.CharField()
    plays = serializers.IntegerField()


class ListenerStatsSerializer(serializers.Serializer):
    """The requester's own statistics; the user is implicit and never returned."""

    range = ListenerRangeSerializer()
    plays = serializers.IntegerField()
    listening_seconds = serializers.IntegerField()
    top_songs = TopSongSerializer(many=True)
    top_artists = TopArtistSerializer(many=True)
    top_albums = TopAlbumSerializer(many=True)
    top_genres = TopGenreSerializer(many=True)


class HistoryItemSerializer(serializers.ModelSerializer):
    """One listen in the user's own history; the user is implicit and never returned."""

    played_at = serializers.DateTimeField(source="created_at", read_only=True)
    context = serializers.CharField(read_only=True)
    song = DiscoverySongSerializer(read_only=True)

    class Meta:
        model = ListeningEvent
        fields = ["id", "played_at", "context", "song"]
        read_only_fields = fields


class BrowseFeedSerializer(serializers.Serializer):
    """
    The browse feed (WBS-7.3) in one response. Rooms and albums use the shapes of
    the room list and the album list, so clients can reuse their cards.
    """

    rooms = RoomSerializer(many=True, read_only=True)
    trending = DiscoverySongSerializer(many=True, read_only=True)
    new_songs = DiscoverySongSerializer(many=True, read_only=True)
    new_singles = DiscoverySingleSerializer(many=True, read_only=True)
    new_albums = AlbumSerializer(many=True, read_only=True)
