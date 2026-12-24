"""
Streaming API (WBS-8.1): time-limited audio URLs for the player.

One song (the player asks again for a fresh URL when one expires):

    GET /api/catalogue/songs/{id}/stream/
    -> {"song": 3, "stream_url": "https://...", "expires_at": "...",
        "mime_type": "audio/mpeg", "duration_seconds": 245}

A whole queue in one call (also used to restore a saved queue):

    POST /api/stream-urls/   {"song_ids": [3, 5, 9]}
    -> {"results": [{"song": {...}, "stream_url": "...", "expires_at": "..."}, ...],
        "unavailable": [9]}

Access: logged-in users only, and only songs Song.objects.visible_to allows
(published songs, your own drafts, everything for admins); other songs are 404,
or listed under "unavailable" in a batch.

URLs: with Azure Blob Storage, a read-only SAS URL valid for
MEDIA_URL_EXPIRY_SECONDS. Blob Storage answers HTTP range requests, so the
player can seek. With local disk storage (development) the URL is the plain
/media/ URL: it does not expire and Django's dev server does not support range
requests, so seeking only works against Azure/Azurite.
"""
import logging
from datetime import datetime, timedelta

from django.conf import settings
from django.utils import timezone
from drf_spectacular.utils import extend_schema
from rest_framework import serializers, status
from rest_framework.exceptions import APIException, NotFound
from rest_framework.response import Response
from rest_framework.views import APIView
from storages.backends.azure_storage import AzureStorage

from .models import Song
from .serializers import ArtistSerializer, song_cover_url

logger = logging.getLogger(__name__)

MAX_BATCH_SONGS = 50


class AudioUnavailable(NotFound):
    """The song exists, but its audio file is missing from storage."""

    default_detail = "The audio for this song is not available."
    default_code = "audio_unavailable"


class StorageUnavailable(APIException):
    """Storage could not be reached or refused the request."""

    status_code = status.HTTP_503_SERVICE_UNAVAILABLE
    default_detail = "Audio storage is not reachable right now. Please try again."
    default_code = "storage_unavailable"


def stream_url(song, request, *, check_exists=False) -> tuple[str, datetime]:
    """
    A URL the browser can play `song` from, and when it stops working.

    `check_exists` asks storage whether the file is really there (one extra
    round trip), so a missing file is a clear 404 instead of a broken player.
    """
    name = song.audio_file.name
    if not name:
        raise AudioUnavailable()
    storage = song.audio_file.storage
    lifetime = settings.MEDIA_URL_EXPIRY_SECONDS
    # Taken before the URL is signed, so it is never later than the real expiry.
    expires_at = timezone.now() + timedelta(seconds=lifetime)

    try:
        if check_exists and not storage.exists(name):
            raise AudioUnavailable()
        if isinstance(storage, AzureStorage):
            url = storage.url(name, expire=lifetime)
        else:
            url = request.build_absolute_uri(storage.url(name))
    except AudioUnavailable:
        raise
    except Exception as exc:  # network errors, bad credentials, storage outages
        logger.exception("Could not create a stream URL for song %s", song.pk)
        raise StorageUnavailable() from exc
    return url, expires_at


# --------------------------------------------------------------------------
# Serializers (also the /api/docs/ schema)
# --------------------------------------------------------------------------
class StreamAccessSerializer(serializers.Serializer):
    song = serializers.IntegerField(help_text="Song id.")
    stream_url = serializers.URLField(help_text="Time-limited URL to play the audio from.")
    expires_at = serializers.DateTimeField(help_text="Ask for a new URL before this time.")
    mime_type = serializers.CharField()
    duration_seconds = serializers.IntegerField(allow_null=True)


class StreamSongSerializer(serializers.ModelSerializer):
    """What the player shows for a queued song."""

    artist = ArtistSerializer(read_only=True)
    cover = serializers.SerializerMethodField()

    class Meta:
        model = Song
        fields = ["id", "title", "artist", "duration_seconds", "cover"]
        read_only_fields = fields

    def get_cover(self, song) -> str | None:
        return song_cover_url(song, self.context.get("request"))


class BatchItemSerializer(serializers.Serializer):
    song = StreamSongSerializer()
    stream_url = serializers.URLField()
    expires_at = serializers.DateTimeField()


class BatchRequestSerializer(serializers.Serializer):
    song_ids = serializers.ListField(
        child=serializers.IntegerField(min_value=1),
        min_length=1,
        max_length=MAX_BATCH_SONGS,
        help_text=f"Song ids in queue order, at most {MAX_BATCH_SONGS}.",
    )


class BatchResponseSerializer(serializers.Serializer):
    results = BatchItemSerializer(many=True, help_text="Playable songs, in the order asked for.")
    unavailable = serializers.ListField(
        child=serializers.IntegerField(),
        help_text="Ids that don't exist or that you may not play; skip them in the queue.",
    )


# --------------------------------------------------------------------------
# Views
# --------------------------------------------------------------------------
def stream_response(song, request) -> Response:
    url, expires_at = stream_url(song, request, check_exists=True)
    data = StreamAccessSerializer({
        "song": song.pk,
        "stream_url": url,
        "expires_at": expires_at,
        "mime_type": song.mime_type,
        "duration_seconds": song.duration_seconds,
    }).data
    return no_store(Response(data))


def no_store(response: Response) -> Response:
    """Signed URLs must not end up in browser or proxy caches."""
    response["Cache-Control"] = "no-store"
    return response


class StreamUrlsView(APIView):
    """POST /api/stream-urls/: stream URLs for a whole queue in one call."""

    @extend_schema(
        tags=["catalogue"],
        summary="Stream URLs for several songs (player queue)",
        description=(
            f"Up to {MAX_BATCH_SONGS} song ids. Returns the playable songs in the order "
            "asked for, each with its stream URL, and lists the other ids under "
            "`unavailable`. Duplicate ids are returned once. Files are not checked "
            "one by one here; if one fails to play, ask `GET /api/catalogue/songs/{id}/stream/` "
            "for a clear error."
        ),
        request=BatchRequestSerializer,
        responses=BatchResponseSerializer,
    )
    def post(self, request):
        params = BatchRequestSerializer(data=request.data)
        params.is_valid(raise_exception=True)
        ids = list(dict.fromkeys(params.validated_data["song_ids"]))  # unique, order kept

        songs = Song.objects.visible_to(request.user).in_bulk(ids)
        results, unavailable = [], []
        for song_id in ids:
            song = songs.get(song_id)
            if song is None or not song.audio_file.name:
                unavailable.append(song_id)
                continue
            url, expires_at = stream_url(song, request)
            results.append({"song": song, "stream_url": url, "expires_at": expires_at})

        data = BatchResponseSerializer(
            {"results": results, "unavailable": unavailable}, context={"request": request}
        ).data
        return no_store(Response(data))
