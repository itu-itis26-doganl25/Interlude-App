"""Room API serializers (WBS-9.1, WBS-9.3)."""
from django.conf import settings
from django.contrib.auth import get_user_model
from rest_framework import serializers

from apps.accounts.serializers import avatar_url
from apps.catalogue.models import Song

from .models import ChatMessage, JoinRequest, QueuedSong, Room, RoomParticipant


class RoomUserSerializer(serializers.ModelSerializer):
    class Meta:
        model = get_user_model()
        fields = ["id", "username"]
        read_only_fields = fields


class ParticipantUserSerializer(RoomUserSerializer):
    """A person in the participant list: also their name and picture, for the avatar."""

    avatar_url = serializers.SerializerMethodField()

    class Meta(RoomUserSerializer.Meta):
        fields = RoomUserSerializer.Meta.fields + ["display_name", "avatar_url"]
        read_only_fields = fields

    def get_avatar_url(self, user) -> str | None:
        return avatar_url(user, self.context.get("request"))


class RoomSongSerializer(serializers.ModelSerializer):
    class Meta:
        model = Song
        fields = ["id", "title"]
        read_only_fields = fields


class ParticipantSerializer(serializers.ModelSerializer):
    user = ParticipantUserSerializer(read_only=True)

    class Meta:
        model = RoomParticipant
        fields = ["user", "joined_at", "is_cohost"]
        read_only_fields = fields


class JoinRequestSerializer(serializers.ModelSerializer):
    """Someone waiting for the host's approval (FR-65)."""

    user = RoomUserSerializer(read_only=True)

    class Meta:
        model = JoinRequest
        fields = ["id", "user", "created_at"]
        read_only_fields = fields


class RoomSerializer(serializers.ModelSerializer):
    """
    A room in the room list (FR-27): name, host, participant count, current
    track, and its access settings (FR-49, FR-50). The invite token is shown
    only to the host; pass the viewing user as context["user"].
    """

    host = RoomUserSerializer(read_only=True)
    current_song = RoomSongSerializer(read_only=True)
    participant_count = serializers.IntegerField(read_only=True)
    capacity = serializers.SerializerMethodField()
    invite_token = serializers.SerializerMethodField()
    now_playing = serializers.SerializerMethodField()
    description = serializers.CharField(
        max_length=200, required=False, allow_blank=True, allow_null=True, default="",
    )

    class Meta:
        model = Room
        fields = [
            "id", "name", "description", "host", "participant_count", "capacity", "current_song",
            "now_playing", "is_private", "auto_approve", "invite_token", "created_at",
        ]
        read_only_fields = ["created_at"]

    def get_capacity(self, room) -> int:
        return settings.ROOM_CAPACITY

    def get_now_playing(self, room) -> dict | None:
        """
        What the room plays, for room cards: cover (the song's, else its album's),
        artist, length, where it is now and whether it plays. None without a song.
        """
        song = room.current_song
        if song is None:
            return None
        from .playback import resume_position  # playback imports this module

        cover = song.cover or (song.album.cover if song.album_id else None)
        request = self.context.get("request")
        cover_url = None
        if cover:
            cover_url = request.build_absolute_uri(cover.url) if request else cover.url
        return {
            "cover": cover_url,
            "artist": song.artist.username,
            "duration_seconds": song.duration_seconds,
            "position_seconds": round(resume_position(room), 1),
            "is_playing": room.is_playing,
        }

    def get_invite_token(self, room) -> str | None:
        user = self.context.get("user")
        return room.invite_token if user is not None and user.id == room.host_id else None

    def validate_name(self, value: str) -> str:
        value = value.strip()
        if not value:
            raise serializers.ValidationError("Enter a room name.")
        return value

    def validate_description(self, value: str | None) -> str:
        return (value or "").strip()


class RoomDetailSerializer(RoomSerializer):
    """The room page: everything in the list entry plus who is in the room."""

    participants = ParticipantSerializer(many=True, read_only=True)

    class Meta(RoomSerializer.Meta):
        fields = RoomSerializer.Meta.fields + ["participants"]


class MediaAccessSerializer(serializers.Serializer):
    """Where and how to connect to the room's audio (the Go media server)."""

    url = serializers.URLField()
    token = serializers.CharField()
    expires_at = serializers.DateTimeField()


class RoomWithMediaSerializer(RoomDetailSerializer):
    """Room page after creating or joining: also how to connect to its audio."""

    media = MediaAccessSerializer(allow_null=True, read_only=True)

    class Meta(RoomDetailSerializer.Meta):
        fields = RoomDetailSerializer.Meta.fields + ["media"]


class PlaybackSongSerializer(serializers.ModelSerializer):
    """The room's current song, as the player bar shows it (WBS-11.2)."""

    class Meta:
        model = Song
        fields = ["id", "title", "duration_seconds"]
        read_only_fields = fields


def playback_state(song, playing: bool) -> dict:
    return {"song": PlaybackSongSerializer(song).data if song else None, "playing": playing}


class ChatReplySerializer(serializers.ModelSerializer):
    """The message a reply answers, shown above the reply: who wrote it and its text."""

    author = RoomUserSerializer(read_only=True, allow_null=True)
    song = RoomSongSerializer(read_only=True, allow_null=True)  # song requests

    class Meta:
        model = ChatMessage
        fields = ["id", "kind", "author", "text", "song"]
        read_only_fields = fields


class ChatMessageSerializer(serializers.ModelSerializer):
    """A chat message as clients see it (WBS-10.2)."""

    author = RoomUserSerializer(read_only=True, allow_null=True)
    song = RoomSongSerializer(read_only=True, allow_null=True)
    request_status = serializers.SerializerMethodField()
    recipient = RoomUserSerializer(read_only=True, allow_null=True)  # whispers only (WBS-10.5)
    reply_to = ChatReplySerializer(read_only=True, allow_null=True)

    class Meta:
        model = ChatMessage
        fields = [
            "id", "kind", "author", "recipient", "text", "song", "request_status",
            "reply_to", "created_at",
        ]
        read_only_fields = fields

    def get_request_status(self, message) -> str | None:
        return message.request_status or None  # only song requests have one


class ChatHistorySerializer(serializers.Serializer):
    """A page of older messages, newest first; pass next_before to get the page after."""

    results = ChatMessageSerializer(many=True)
    next_before = serializers.IntegerField(allow_null=True)


class QueuedSongSerializer(serializers.ModelSerializer):
    """A song waiting in a room's queue (WBS-9.6)."""

    song = RoomSongSerializer(read_only=True)
    requested_by = RoomUserSerializer(read_only=True, allow_null=True)

    class Meta:
        model = QueuedSong
        fields = ["id", "song", "requested_by", "added_at"]
        read_only_fields = fields


def queue_state(room_id: int) -> list[dict]:
    """The room's queue as clients see it; songs unpublished meanwhile are left out."""
    items = (
        QueuedSong.objects.filter(room_id=room_id, song__is_published=True)
        .select_related("song", "requested_by")
    )
    return [dict(item) for item in QueuedSongSerializer(items, many=True).data]
