from django.contrib.auth import get_user_model
from django.db import transaction
from drf_spectacular.utils import extend_schema_field
from rest_framework import serializers

from .models import Album, Genre, Song, SongLike

_UNSET = object()


def delete_files_on_commit(names, storage) -> None:
    """Remove replaced/deleted media from storage once the DB change is committed."""
    names = [n for n in names if n]
    if names:
        transaction.on_commit(lambda: [storage.delete(n) for n in names])


class ArtistSerializer(serializers.ModelSerializer):
    class Meta:
        model = get_user_model()
        fields = ["id", "username"]
        read_only_fields = fields


def song_cover_url(song, request) -> str | None:
    """The song's own cover, else its album's; None when neither has one."""
    cover = song.cover or (song.album.cover if song.album_id else None)
    if not cover:
        return None
    return request.build_absolute_uri(cover.url) if request is not None else cover.url


MAX_GENRES_PER_SONG = 6


class GenreNameField(serializers.SlugRelatedField):
    """
    A genre given by its name, ignoring case ("jazz" finds "Jazz"). Only names
    on the fixed list are accepted; the list is at /api/catalogue/genres/.
    """

    default_error_messages = {
        "does_not_exist": '"{value}" is not a known genre. Pick one from /api/catalogue/genres/.',
        "invalid": "Each genre must be a name (text).",
    }

    def __init__(self, **kwargs):
        kwargs.setdefault("slug_field", "name")
        if not kwargs.get("read_only"):
            kwargs.setdefault("queryset", Genre.objects.all())
        super().__init__(**kwargs)

    def to_internal_value(self, data):
        if not isinstance(data, str):
            self.fail("invalid")
        try:
            return self.get_queryset().get(name__iexact=data.strip())
        except Genre.DoesNotExist:
            self.fail("does_not_exist", value=data)


def genre_names_field(**kwargs):
    """Read and write a song's genres as a list of names, e.g. ["Jazz", "Soul"]."""
    return GenreNameField(many=True, **kwargs)


class GenreSerializer(serializers.ModelSerializer):
    class Meta:
        model = Genre
        fields = ["id", "name"]
        read_only_fields = fields


class ReplaceFilesMixin:
    """On update, a newly uploaded file replaces the old one in storage."""

    file_fields: tuple[str, ...] = ()

    def update(self, instance, validated_data):
        replaced = [
            getattr(instance, f).name
            for f in self.file_fields
            if f in validated_data and getattr(instance, f)
        ]
        storage = instance._meta.get_field(self.file_fields[0]).storage
        instance = super().update(instance, validated_data)
        delete_files_on_commit(replaced, storage)
        return instance


class SongSerializer(ReplaceFilesMixin, serializers.ModelSerializer):
    file_fields = ("audio_file", "cover")

    artist = ArtistSerializer(read_only=True)
    album = serializers.PrimaryKeyRelatedField(
        queryset=Album.objects.all(), required=False, allow_null=True
    )
    album_title = serializers.CharField(source="album.title", read_only=True)
    genres = genre_names_field(required=False)
    like_count = serializers.SerializerMethodField()
    is_liked = serializers.SerializerMethodField()

    class Meta:
        model = Song
        fields = [
            "id",
            "title",
            "artist",
            "album",
            "album_title",
            "track_number",
            "genres",
            "audio_file",
            "cover",
            "duration_seconds",
            "file_size",
            "mime_type",
            "rights_confirmed",
            "is_published",
            "like_count",
            "is_liked",
            "created_at",
            "updated_at",
        ]
        read_only_fields = [
            "duration_seconds",
            "file_size",
            "mime_type",
            "created_at",
            "updated_at",
        ]
        # The raw audio URL is never returned; playback goes through the
        # streaming endpoint (WBS-8.1), which issues time-limited URLs.
        extra_kwargs = {"audio_file": {"write_only": True}}
        # The conditional unique constraint is checked in validate() instead,
        # so the error message is clear.
        validators = []

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **kwargs)
        if isinstance(self.instance, Song):
            # Editing metadata must not require re-uploading the audio.
            self.fields["audio_file"].required = False

    @extend_schema_field(serializers.IntegerField())
    def get_like_count(self, song) -> int:
        """Annotated by Song.objects.with_like_info(); counted directly otherwise."""
        annotated = getattr(song, "like_count", _UNSET)
        if annotated is not _UNSET:
            return annotated
        return song.likes.count()

    @extend_schema_field(serializers.BooleanField())
    def get_is_liked(self, song) -> bool:
        """Whether the logged-in user likes this song (false when logged out)."""
        annotated = getattr(song, "is_liked", _UNSET)
        if annotated is not _UNSET:
            return annotated
        request = self.context.get("request")
        user = getattr(request, "user", None)
        if not user or not user.is_authenticated:
            return False
        return SongLike.objects.filter(song=song, user=user).exists()

    def _value(self, attrs, name):
        """The value after this request: the new one if sent, else the stored one."""
        if name in attrs:
            return attrs[name]
        return getattr(self.instance, name) if self.instance else None

    def validate_genres(self, genres):
        unique = list(dict.fromkeys(genres))  # "jazz" and "Jazz" count once
        if len(unique) > MAX_GENRES_PER_SONG:
            raise serializers.ValidationError(
                f"A song can have at most {MAX_GENRES_PER_SONG} genres."
            )
        return unique

    def validate(self, attrs):
        artist = self.instance.artist if self.instance else self.context["request"].user
        album = self._value(attrs, "album")
        track_number = self._value(attrs, "track_number")
        errors = {}

        if album is not None and album.artist_id != artist.id:
            errors["album"] = "You can only add songs to your own albums."
        elif album is not None and track_number is not None:
            clash = Song.objects.filter(album=album, track_number=track_number)
            if self.instance:
                clash = clash.exclude(pk=self.instance.pk)
            if clash.exists():
                errors["track_number"] = f"Track {track_number} already exists on this album."

        if self._value(attrs, "is_published") and not self._value(attrs, "rights_confirmed"):
            errors["rights_confirmed"] = "Confirm you hold the rights before publishing."

        if errors:
            raise serializers.ValidationError(errors)
        return attrs


class AlbumSerializer(ReplaceFilesMixin, serializers.ModelSerializer):
    file_fields = ("cover",)

    artist = ArtistSerializer(read_only=True)
    song_count = serializers.SerializerMethodField()

    class Meta:
        model = Album
        fields = [
            "id",
            "title",
            "artist",
            "description",
            "cover",
            "release_date",
            "song_count",
            "created_at",
            "updated_at",
        ]
        read_only_fields = ["created_at", "updated_at"]

    @extend_schema_field(serializers.IntegerField())
    def get_song_count(self, album) -> int:
        """Number of published songs (annotated in list/detail views)."""
        annotated = getattr(album, "song_count", _UNSET)
        if annotated is not _UNSET:
            return annotated
        return album.songs.filter(is_published=True).count()


class AlbumDetailSerializer(AlbumSerializer):
    songs = SongSerializer(many=True, read_only=True, source="visible_songs")

    class Meta(AlbumSerializer.Meta):
        fields = AlbumSerializer.Meta.fields + ["songs"]


class SongLikeStatusSerializer(serializers.Serializer):
    """Returned by like/unlike so the client can update the heart and the count."""

    liked = serializers.BooleanField()
    like_count = serializers.IntegerField()
