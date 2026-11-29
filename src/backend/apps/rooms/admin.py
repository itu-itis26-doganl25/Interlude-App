"Shows listening rooms and who is in them in the Django admin site at /admin/"
from django.contrib import admin

from .models import JoinRequest, Room, RoomParticipant


class ParticipantInline(admin.TabularInline):
    """Who is in the room right now, in join order."""

    model = RoomParticipant
    extra = 0
    fields = ("user", "joined_at")
    readonly_fields = fields


class JoinRequestInline(admin.TabularInline):
    """People waiting for the host's approval (private rooms, WBS-9.3)."""

    model = JoinRequest
    extra = 0
    fields = ("user", "created_at")
    readonly_fields = fields


@admin.register(Room)
class RoomAdmin(admin.ModelAdmin):
    list_display = ("name", "host", "is_private", "is_active", "created_at", "closed_at")
    list_filter = ("is_active", "is_private")
    search_fields = ("name", "host__username")
    readonly_fields = ("invite_token",)
    inlines = [ParticipantInline, JoinRequestInline]
