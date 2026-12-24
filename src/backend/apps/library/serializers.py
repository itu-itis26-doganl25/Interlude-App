from rest_framework import serializers

from apps.catalogue.serializers import AlbumSerializer, SongSerializer
from apps.playlists.serializers import PlaylistSerializer
from apps.profiles.serializers import PersonCardSerializer, PersonSerializer

from . import services

OVERVIEW_DEFAULT_LIMIT = 20
OVERVIEW_MAX_LIMIT = 50


class SavedAlbumSerializer(AlbumSerializer):
    """An album as in /api/catalogue/albums/, plus when it was saved."""

    saved_at = serializers.DateTimeField(read_only=True)

    class Meta(AlbumSerializer.Meta):
        fields = AlbumSerializer.Meta.fields + ["saved_at"]
        read_only_fields = fields


class SavedPlaylistSerializer(PlaylistSerializer):
    """A playlist as in /api/playlists/, plus when it was saved."""

    saved_at = serializers.DateTimeField(read_only=True)

    class Meta(PlaylistSerializer.Meta):
        fields = PlaylistSerializer.Meta.fields + ["saved_at"]
        read_only_fields = fields


class SavedArtistPlaylistSerializer(serializers.Serializer):
    """An artist's "All about" playlist; `id` is the artist's id, as in its URLs."""

    id = serializers.IntegerField(read_only=True)
    artist = PersonSerializer(source="*", read_only=True)
    song_count = serializers.IntegerField(read_only=True)
    saved_at = serializers.DateTimeField(read_only=True)


class SaveStatusSerializer(serializers.Serializer):
    """Answer of save/unsave, so the client can update its button."""

    saved = serializers.BooleanField()


class SaveStateSerializer(SaveStatusSerializer):
    """
    GET on an album or playlist: is it saved, and may this user save it at all?
    `can_save` is false for your own playlists and for hidden or unknown items,
    so clients show the save button only when the server allows it.
    """

    can_save = serializers.BooleanField()


class SectionQuerySerializer(serializers.Serializer):
    ordering = serializers.ChoiceField(
        choices=services.ORDERINGS,
        default="recent",
        help_text=(
            "`recent`: newest like / save first (default). `title`: A to Z. "
            "`artist`: by artist A to Z (a playlist's owner), then title."
        ),
    )


class OverviewQuerySerializer(serializers.Serializer):
    limit = serializers.IntegerField(
        min_value=1,
        max_value=OVERVIEW_MAX_LIMIT,
        default=OVERVIEW_DEFAULT_LIMIT,
        help_text="Items per section (the newest first); `count` is always the full total.",
    )


# ---- Overview response shape (for the API docs) ----
class LibrarySongSection(serializers.Serializer):
    count = serializers.IntegerField()
    results = SongSerializer(many=True)


class LibraryAlbumSection(serializers.Serializer):
    count = serializers.IntegerField()
    results = SavedAlbumSerializer(many=True)


class LibraryArtistSection(serializers.Serializer):
    count = serializers.IntegerField()
    results = PersonCardSerializer(many=True)


class LibraryPlaylistSection(serializers.Serializer):
    count = serializers.IntegerField()
    results = PlaylistSerializer(many=True)


class LibrarySavedPlaylistSection(serializers.Serializer):
    count = serializers.IntegerField()
    results = SavedPlaylistSerializer(many=True)


class LibrarySavedArtistPlaylistSection(serializers.Serializer):
    count = serializers.IntegerField()
    results = SavedArtistPlaylistSerializer(many=True)


class LibraryOverviewSerializer(serializers.Serializer):
    liked_songs = LibrarySongSection()
    saved_albums = LibraryAlbumSection()
    followed_artists = LibraryArtistSection()
    playlists = LibraryPlaylistSection()
    saved_playlists = LibrarySavedPlaylistSection()
    saved_artist_playlists = LibrarySavedArtistPlaylistSection()
