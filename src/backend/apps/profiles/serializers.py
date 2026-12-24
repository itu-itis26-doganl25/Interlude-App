"""
Owner: Sudenaz. Profile view and edit (WBS-4.1, Mobile–Backend Contract "Profiles").
"""

import json
from urllib.parse import urlsplit

from django.core.exceptions import ValidationError as DjangoValidationError
from django.core.validators import URLValidator
from django.db import transaction
from rest_framework import serializers

from apps.accounts.models import Role, User
from apps.accounts.serializers import UserSerializer, avatar_url
from apps.catalogue.validators import (
    validate_image_content,
    validate_image_extension,
    validate_image_size,
)

from . import services

MAX_LINKS = 5


# ---------- read side: small cards used inside a profile ----------


class PersonSerializer(serializers.ModelSerializer):
    """How a person is shown anywhere: no e-mail, unlike the signed-in user's own data."""

    avatar_url = serializers.SerializerMethodField()

    class Meta:
        model = User
        fields = ("id", "username", "display_name", "avatar_url", "role")
        read_only_fields = fields

    def get_avatar_url(self, user) -> str | None:
        return avatar_url(user, self.context.get("request"))


class PersonCardSerializer(PersonSerializer):
    """A person in a list: the public card plus whether the caller follows them (WBS-4.3)."""

    is_following = serializers.BooleanField(read_only=True)

    class Meta(PersonSerializer.Meta):
        fields = (*PersonSerializer.Meta.fields, "is_following")
        read_only_fields = fields


def person_card(user, is_following, request) -> dict:
    """The card of the person a follow row points to."""
    return {
        **PersonSerializer(user, context={"request": request}).data,
        "is_following": bool(is_following),
    }


class FollowStateSerializer(serializers.Serializer):
    is_following = serializers.BooleanField()
    follower_count = serializers.IntegerField()


class FriendSerializer(PersonCardSerializer):
    """A friend: a person card plus what they are listening to now (WBS-10.3)."""

    now_playing = serializers.JSONField(allow_null=True, read_only=True)

    class Meta(PersonCardSerializer.Meta):
        fields = (*PersonCardSerializer.Meta.fields, "now_playing")
        read_only_fields = fields


def _file_url(field, request):
    if not field:
        return None
    return request.build_absolute_uri(field.url) if request else field.url


class SongCardSerializer(serializers.Serializer):
    """The contract's song shape: id, title, artist, album, cover, duration_seconds."""

    id = serializers.IntegerField()
    title = serializers.CharField()
    artist = PersonSerializer()
    album = serializers.SerializerMethodField()
    cover = serializers.SerializerMethodField()
    duration_seconds = serializers.IntegerField(allow_null=True)

    def get_album(self, song) -> dict | None:
        return {"id": song.album_id, "title": song.album.title} if song.album_id else None

    def get_cover(self, song) -> str | None:
        cover = song.cover or (song.album.cover if song.album_id else None)
        return _file_url(cover, self.context.get("request"))


class PopularSongSerializer(SongCardSerializer):
    play_count = serializers.IntegerField()
    # Whether the viewer likes the song.
    is_liked = serializers.BooleanField()


class AlbumCardSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    title = serializers.CharField()
    cover = serializers.SerializerMethodField()
    release_date = serializers.DateField(allow_null=True)

    def get_cover(self, album) -> str | None:
        return _file_url(album.cover, self.context.get("request"))


class ProfileSerializer(serializers.Serializer):
    """
    GET /api/profiles/{id}/. Every role gets user, bio, links, is_me and the follow
    fields (follower_count, following_count, is_following); listeners add recently_played
    and followed_artists, musicians add popular_songs and albums.
    """

    user = serializers.SerializerMethodField()
    bio = serializers.CharField()
    links = serializers.JSONField()
    is_me = serializers.SerializerMethodField()

    def get_user(self, user) -> dict:
        return PersonSerializer(user, context=self.context).data

    def get_is_me(self, user) -> bool:
        return user == self.context["request"].user

    def to_representation(self, user):
        data = super().to_representation(user)
        ctx = self.context
        viewer = ctx["request"].user
        data["follower_count"] = services.follower_count(user)
        data["following_count"] = services.following_count(user)
        data["is_following"] = services.is_following(viewer, user)
        # Friends only (WBS-10.3); null for everyone else, including yourself.
        from .live_status import are_friends, now_playing

        data["now_playing"] = (
            now_playing([user], ctx["request"])[user.pk] if are_friends(viewer, user) else None
        )
        if user.role == Role.MUSICIAN:
            data["popular_songs"] = PopularSongSerializer(
                services.popular_songs(user, viewer), many=True, context=ctx
            ).data
            data["albums"] = AlbumCardSerializer(
                services.albums(user, viewer), many=True, context=ctx
            ).data
        else:
            # Hidden from others when the person turned it off (WBS-4.6); you always see your own.
            # An empty list, not a missing key, so the response keeps the same shape.
            shows_history = user == viewer or user.show_recently_played
            data["recently_played"] = (
                SongCardSerializer(services.recently_played_songs(user),
                                    many=True, context=ctx).data
                if shows_history
                else []
            )
            data["followed_artists"] = [
                person_card(artist, following, ctx["request"])
                for artist, following in services.followed_artists(user, viewer)
            ]
        return data


# ---------- write side: PATCH /api/profiles/me/ ----------


class LinksField(serializers.JSONField):
    """Accepts a JSON list, or a JSON string of one (multipart forms can't nest lists)."""

    def to_internal_value(self, data):
        if isinstance(data, str):
            try:
                data = json.loads(data)
            except ValueError as exc:
                raise serializers.ValidationError("Send the links as a JSON list.") from exc
        return super().to_internal_value(data)


def _normalized(url: str) -> str:
    parts = urlsplit(url)
    return f"{parts.netloc.lower()}{parts.path.rstrip('/')}?{parts.query}"


def clean_links(links) -> list[dict]:
    if not isinstance(links, list):
        raise serializers.ValidationError("Send a list of {label, url} objects.")
    if len(links) > MAX_LINKS:
        raise serializers.ValidationError(f"At most {MAX_LINKS} links.")

    check_url = URLValidator(schemes=["http", "https"])
    cleaned, seen = [], set()
    for link in links:
        if not isinstance(link, dict):
            raise serializers.ValidationError("Each link needs a label and a url.")
        label = str(link.get("label", "")).strip()
        url = str(link.get("url", "")).strip()
        if not 1 <= len(label) <= 30:
            raise serializers.ValidationError("A link label must be 1-30 characters.")
        try:
            check_url(url)
        except DjangoValidationError as exc:
            raise serializers.ValidationError(f"Not a valid http(s) address: {url}") from exc
        # "@" or "\\" in the host part can hide the real destination
        # (https://good.com@evil.com goes to evil.com).
        host = urlsplit(url).netloc
        if "@" in host or "\\" in host:
            raise serializers.ValidationError(f"Not a valid http(s) address: {url}")
        key = _normalized(url)
        if key in seen:
            raise serializers.ValidationError("The same address is listed twice.")
        seen.add(key)
        cleaned.append({"label": label, "url": url})
    return cleaned


class ProfileUpdateSerializer(serializers.ModelSerializer):
    links = LinksField(required=False)
    avatar = serializers.FileField(required=False, allow_empty_file=False)
    remove_avatar = serializers.BooleanField(required=False, default=False, write_only=True)

    class Meta:
        model = User
        fields = ("display_name", "bio", "links", "avatar", "remove_avatar")
        extra_kwargs = {
            "display_name": {"required": False, "allow_blank": False, "min_length": 2},
            "bio": {"required": False},
        }

    def validate_links(self, links):
        if links and self.instance.role != Role.MUSICIAN:
            raise serializers.ValidationError("Only musicians can add links.")
        return clean_links(links)

    def validate_avatar(self, file):
        validate_image_extension(file)
        validate_image_size(file)
        validate_image_content(file)
        return file

    def validate(self, attrs):
        if attrs.get("avatar") and attrs.get("remove_avatar"):
            raise serializers.ValidationError(
                {"remove_avatar": "Send a new avatar or remove it, not both."}
            )
        return attrs

    def update(self, user, validated_data):
        remove = validated_data.pop("remove_avatar", False)
        old_avatar = user.avatar.name if user.avatar else ""
        if remove:
            user.avatar = ""
        user = super().update(user, validated_data)
        if old_avatar and (remove or "avatar" in validated_data):
            storage = user.avatar.storage
            # Delete the old file only once the database change is saved.
            transaction.on_commit(lambda: storage.delete(old_avatar))
        return user

    def to_representation(self, user):
        # The app replaces its stored user with this (contract: "returns the user").
        return UserSerializer(user, context=self.context).data


class PrivacySettingsSerializer(serializers.Serializer):
    """
    GET/PATCH /api/me/privacy/: the account's settings (WBS-10.3, WBS-4.6, FR-62).
    Besides what others may see, it holds the playback preferences.
    """

    show_listening_now = serializers.BooleanField(
        help_text="Friends see the song you are playing now."
    )
    show_recently_played = serializers.BooleanField(
        help_text="Others see your recently played songs on your profile."
    )
    autoplay = serializers.BooleanField(
        help_text="Keep playing similar songs when the queue ends."
    )
    data_saver = serializers.BooleanField(
        help_text="Use less mobile data: no prefetching of upcoming songs."
    )

    def update(self, user, validated_data):
        for field, value in validated_data.items():
            setattr(user, field, value)
        user.save(update_fields=list(validated_data))
        return user