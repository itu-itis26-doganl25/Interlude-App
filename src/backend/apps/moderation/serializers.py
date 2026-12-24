from rest_framework import serializers

from apps.catalogue.models import Song
from apps.profiles.serializers import PersonSerializer

from .models import CopyrightReport


class ReportCreateSerializer(serializers.ModelSerializer):
    """What a user sends to report a song: which song, and why (FR-52)."""

    song = serializers.PrimaryKeyRelatedField(queryset=Song.objects.filter(is_published=True))

    class Meta:
        model = CopyrightReport
        fields = ("id", "song", "description", "status", "created_at")
        read_only_fields = ("id", "status", "created_at")
        extra_kwargs = {
            "description": {
                "error_messages": {"blank": "Describe how this song violates your copyright."}
            }
        }

    def validate_song(self, song):
        user = self.context["request"].user
        if song.artist_id == user.id:
            raise serializers.ValidationError("You cannot report your own song.")
        if CopyrightReport.objects.filter(
            reporter=user, song=song, status=CopyrightReport.Status.OPEN
        ).exists():
            raise serializers.ValidationError("You have already reported this song.")
        return song


class ReportedSongSerializer(serializers.Serializer):
    id = serializers.IntegerField()
    title = serializers.CharField()
    is_published = serializers.BooleanField()
    artist = PersonSerializer()


class ReportSerializer(serializers.ModelSerializer):
    """A report as admins see it (UC-22 step 2)."""

    song = ReportedSongSerializer()
    reporter = PersonSerializer(allow_null=True)
    handled_by = PersonSerializer(allow_null=True)

    class Meta:
        model = CopyrightReport
        fields = (
            "id", "song", "reporter", "description", 
            "status", "created_at", "handled_by", "handled_at"
            )
        read_only_fields = fields