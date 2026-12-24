from django.db import transaction
from rest_framework import serializers

from apps.catalogue.models import Album, Song
from apps.catalogue.search import visible_albums
from apps.catalogue.serializers import song_cover_url
from apps.catalogue.validators import (
    validate_image_content,
    validate_image_extension,
    validate_image_size,
)

from .models import Playlist, PlaylistItem


class OwnerSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    username = serializers.CharField()


class PlaylistSongSerializer(serializers.ModelSerializer):
    artist = OwnerSerializer(read_only=True)
    # Whether the viewer likes the song (the heart on each row); the view puts
    # the viewer's liked song ids in the context.
    is_liked = serializers.SerializerMethodField()
    cover = serializers.SerializerMethodField()

    class Meta:
        model = Song
        fields = ["id", "title", "artist", "duration_seconds", "cover", "is_liked"]
        read_only_fields = fields

    def get_cover(self, song) -> str | None:
        return song_cover_url(song, self.context.get("request"))

    def get_is_liked(self, song) -> bool:
        return song.id in self.context.get("liked_song_ids", set())


class PlaylistItemSerializer(serializers.ModelSerializer):
    """
    `is_playable` is false when the song was unpublished after it was added; the
    player skips it (UC-18 E2) and its details are hidden like in the catalogue.
    """

    song = serializers.SerializerMethodField()
    is_playable = serializers.SerializerMethodField()

    class Meta:
        model = PlaylistItem
        fields = ["id", "position", "song", "is_playable", "added_at"]
        read_only_fields = fields

    def _playable(self, item: PlaylistItem) -> bool:
        return item.song_id in self.context.get("playable_song_ids", set())

    def get_is_playable(self, item: PlaylistItem) -> bool:
        return self._playable(item)

    def get_song(self, item: PlaylistItem) -> dict | None:
        if not self._playable(item):
            return None
        return PlaylistSongSerializer(item.song, context=self.context).data


class PlaylistSerializer(serializers.ModelSerializer):
    """
    Visibility: `is_public` (any logged-in user can open and save it) and
    `is_displayed` (also listed on the owner's profile). Showing on the profile
    needs a public playlist; making a playlist private also takes it off the
    profile.
    """

    owner = OwnerSerializer(read_only=True)
    item_count = serializers.IntegerField(read_only=True)
    # The picture is uploaded as multipart `cover`; it is read back as `cover_url`
    # (a time-limited URL on Azure storage). `remove_cover: true` clears it.
    cover = serializers.FileField(required=False, allow_empty_file=False, write_only=True)
    remove_cover = serializers.BooleanField(required=False, default=False, write_only=True)
    cover_url = serializers.SerializerMethodField()

    class Meta:
        model = Playlist
        fields = [
            "id", "name", "description", "cover", "remove_cover", "cover_url",
            "is_public", "is_displayed", "owner", "item_count", "created_at", "updated_at",
        ]
        read_only_fields = ["id", "owner", "item_count", "created_at", "updated_at"]
        extra_kwargs = {"description": {"required": False}}

    def get_cover_url(self, playlist) -> str | None:
        if not playlist.cover:
            return None
        url = playlist.cover.url
        request = self.context.get("request")
        return request.build_absolute_uri(url) if request is not None else url

    def validate_cover(self, file):
        validate_image_extension(file)
        validate_image_size(file)
        validate_image_content(file)
        return file

    def validate_description(self, value: str) -> str:
        # One paragraph: line breaks (and runs of spaces) become a single space.
        return " ".join(value.split())

    def validate(self, attrs):
        if attrs.get("cover") and attrs.get("remove_cover"):
            raise serializers.ValidationError(
                {"remove_cover": ["Send a new cover or remove it, not both."]}
            )
        current = self.instance
        if attrs.get("is_public") is False and "is_displayed" not in attrs:
            attrs["is_displayed"] = False  # private: off the profile too
        public = attrs.get("is_public", current.is_public if current else False)
        displayed = attrs.get("is_displayed", current.is_displayed if current else False)
        if displayed and not public:
            raise serializers.ValidationError(
                {"is_displayed": ["Make the playlist public before showing it on your profile."]}
            )
        return attrs

    def create(self, validated_data):
        validated_data.pop("remove_cover", None)
        return super().create(validated_data)

    def update(self, playlist, validated_data):
        remove = validated_data.pop("remove_cover", False)
        old_cover = playlist.cover.name if playlist.cover else ""
        if remove:
            playlist.cover = ""
        playlist = super().update(playlist, validated_data)
        if old_cover and (remove or "cover" in validated_data):
            storage = playlist.cover.storage
            # Delete the old file only once the database change is saved.
            transaction.on_commit(lambda: storage.delete(old_cover))
        return playlist


class PlaylistDetailSerializer(PlaylistSerializer):
    items = PlaylistItemSerializer(many=True, read_only=True)

    class Meta(PlaylistSerializer.Meta):
        fields = PlaylistSerializer.Meta.fields + ["items"]


class AddAlbumSerializer(serializers.Serializer):
    album = serializers.PrimaryKeyRelatedField(queryset=Album.objects.none())

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get("request")
        if request is not None:
            # Only albums with a song the user may see (same rule as search).
            self.fields["album"].queryset = visible_albums(request.user)


class AddAlbumResultSerializer(serializers.Serializer):
    """What adding an album did: the new items, and how many songs were already there."""

    added = PlaylistItemSerializer(many=True)
    skipped = serializers.IntegerField()


class AddSongSerializer(serializers.Serializer):
    song = serializers.PrimaryKeyRelatedField(queryset=Song.objects.none())

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        request = self.context.get("request")
        if request is not None:
            # Only songs the user can play may be added (catalogue visibility rule).
            self.fields["song"].queryset = Song.objects.visible_to(request.user)
