"This file sets up how Album and Song models look and behave in the Django admin site at /admin/"
from django.contrib import admin

from .models import Album, Song, SongLike


class SongInline(admin.TabularInline):
    """
    Read-only list of the album's songs. Songs need an artist and an audio file,
    so they are added and edited on the Song page, not from here.
    """
    model = Song
    extra = 0
    fields = ("track_number", "title", "is_published")
    readonly_fields = fields
    show_change_link = True
    can_delete = False

    def has_add_permission(self, request, obj=None):
        return False

@admin.register(Album)
# Makes albums appear in the admin.
class AlbumAdmin(admin.ModelAdmin):
    list_display = ("title", "artist", "release_date", "created_at")
    search_fields = ("title", "artist__username")
    inlines = [SongInline]


@admin.register(Song)
class SongAdmin(admin.ModelAdmin):
    list_display = ("title", "artist", "album", "genre", "is_published", "created_at")
    list_filter = ("is_published", "genre")
    search_fields = ("title", "artist__username", "album__title")
    readonly_fields = ("file_size", "mime_type", "created_at", "updated_at")


@admin.register(SongLike)
class SongLikeAdmin(admin.ModelAdmin):
    list_display = ("user", "song", "created_at")
    search_fields = ("user__username", "song__title")
    raw_id_fields = ("user", "song")
    readonly_fields = ("duration_seconds", "file_size", "mime_type", "created_at", "updated_at")
