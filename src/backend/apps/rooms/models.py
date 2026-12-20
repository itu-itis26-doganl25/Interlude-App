"""
Owner: D (Kağan). Listening rooms — WBS-9.1 (create, list, join, leave).

Access and capacity (WBS-9.3): public rooms are listed and open to anyone;
private rooms are invite-only (invite_token) and, with auto_approve off, each
joiner waits for the host's approval (JoinRequest). Presence over WebSocket
(WBS-10.1) and synchronized playback (WBS-11.2) build on these models.
"""
from django.conf import settings
from django.db import models


class Room(models.Model):
    name = models.CharField(max_length=100)
    # Optional line from the host about the room (FR-26); empty when not given.
    description = models.CharField(max_length=200, blank=True, default="")
    host = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="hosted_rooms"
    )
    current_song = models.ForeignKey(
        "catalogue.Song", on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )
    # Private rooms never appear in the room list; the invite token is the
    # only way in (FR-50, FR-57). Public rooms have no token.
    is_private = models.BooleanField(default=False)
    invite_token = models.CharField(max_length=64, unique=True, null=True, blank=True)
    # Private rooms only: off means the host approves each joiner (FR-65).
    auto_approve = models.BooleanField(default=True)
    # The host's song and whether it is playing (WBS-11.2). The exact position
    # lives on the media server, which streams the audio. Django keeps where the
    # song was (position_seconds) and since when it plays from there
    # (playing_since), so it can pick the song up again if the media server
    # restarts and forgets it.
    is_playing = models.BooleanField(default=False)
    position_seconds = models.FloatField(default=0)
    playing_since = models.DateTimeField(null=True, blank=True)
    # Closed rooms are kept (not deleted) so listening events can still point at them.
    is_active = models.BooleanField(default=True, db_index=True)
    created_at = models.DateTimeField(auto_now_add=True)
    closed_at = models.DateTimeField(null=True, blank=True)

    class Meta:
        ordering = ["-created_at"]

    def __str__(self) -> str:
        return self.name


class RoomParticipant(models.Model):
    """A user who is currently in a room. The row is deleted when they leave."""

    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name="participants")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="room_memberships"
    )
    joined_at = models.DateTimeField(auto_now_add=True)
    is_cohost = models.BooleanField(
        default=False,
        help_text="The host made them a co-host: they control the music too.",
    )

    class Meta:
        # Join order decides who becomes host when the host leaves (FR-28).
        ordering = ["joined_at", "id"]
        constraints = [
            models.UniqueConstraint(fields=["room", "user"], name="rooms_unique_participant"),
        ]

    def __str__(self) -> str:
        return f"{self.user} in {self.room}"


class RoomConnection(models.Model):
    """
    One open WebSocket to a room (WBS-10.1). A participant is "online" while
    they have at least one; a user can have several (web tab and phone).
    Rows are removed when the socket closes.
    """

    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name="connections")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="room_connections"
    )
    channel_name = models.CharField(max_length=255, unique=True)
    connected_at = models.DateTimeField(auto_now_add=True)

    def __str__(self) -> str:
        return f"{self.user} connected to {self.room}"


class JoinRequest(models.Model):
    """
    Someone with the invite asking to join a private room whose host approves
    each joiner (WBS-9.3, FR-65). Deleted once decided or cancelled.
    """

    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name="join_requests")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="room_join_requests"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["created_at", "id"]
        constraints = [
            models.UniqueConstraint(fields=["room", "user"], name="rooms_unique_join_request"),
        ]

    def __str__(self) -> str:
        return f"{self.user} asks to join {self.room}"


class ChatMessage(models.Model):
    """
    A message in a room's chat (WBS-10.2). People post text; the server posts
    system messages (joins, leaves, host changes); song requests (WBS-9.6) use
    kind "request" with a song and its status. Messages are kept when the room
    closes and deleted with their author's account (WBS-4.5).
    """

    class Kind(models.TextChoices):
        TEXT = "text"
        SYSTEM = "system"
        REQUEST = "request"
        WHISPER = "whisper"  # WBS-10.5: seen only by author and recipient

    MAX_LENGTH = 500

    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name="messages")
    author = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, null=True, blank=True,
        related_name="room_messages",
    )  # empty for system messages
    kind = models.CharField(max_length=10, choices=Kind.choices, default=Kind.TEXT)
    text = models.CharField(max_length=MAX_LENGTH, blank=True)
    song = models.ForeignKey(
        "catalogue.Song", on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )  # requests only (WBS-9.6)
    request_status = models.CharField(max_length=10, blank=True, default="")  # WBS-9.6
    recipient = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, null=True, blank=True,
        related_name="room_whispers",
    )  # whispers only (WBS-10.5)
    reply_to = models.ForeignKey(
        "self", on_delete=models.SET_NULL, null=True, blank=True, related_name="+"
    )  # the message this one answers; empty once that message is deleted
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        ordering = ["id"]
        indexes = [models.Index(fields=["room", "-id"], name="rooms_chat_room_recent")]
        constraints = [
            # One pending request per user and song in a room (WBS-9.6).
            models.UniqueConstraint(
                fields=["room", "author", "song"],
                condition=models.Q(kind="request", request_status="pending"),
                name="rooms_one_pending_request",
            ),
        ]

    def __str__(self) -> str:
        return f"{self.kind} in {self.room}: {self.text[:40]}"


class RoomBan(models.Model):
    """A user the host banned from a room (WBS-10.5, FR-62); they cannot join it again."""

    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name="bans")
    user = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.CASCADE, related_name="room_bans"
    )
    created_at = models.DateTimeField(auto_now_add=True)

    class Meta:
        constraints = [
            models.UniqueConstraint(fields=["room", "user"], name="rooms_unique_ban"),
        ]

    def __str__(self) -> str:
        return f"{self.user} banned from {self.room}"


class QueuedSong(models.Model):
    """
    A song waiting to be played in a room (WBS-9.6, FR-58). Approving a song request adds
    it at the end; playback takes songs from the front (song_requests.next_in_queue).
    The host can reorder the queue (song_requests.move_in_queue); `position` keeps it.
    """

    room = models.ForeignKey(Room, on_delete=models.CASCADE, related_name="queue")
    song = models.ForeignKey("catalogue.Song", on_delete=models.CASCADE, related_name="+")
    requested_by = models.ForeignKey(
        settings.AUTH_USER_MODEL, on_delete=models.SET_NULL, null=True, blank=True,
        related_name="+",
    )
    added_at = models.DateTimeField(auto_now_add=True)
    position = models.PositiveIntegerField(default=0, help_text="Order in the queue, front first.")

    class Meta:
        ordering = ["position", "id"]

    def __str__(self) -> str:
        return f"{self.song} queued in {self.room}"
