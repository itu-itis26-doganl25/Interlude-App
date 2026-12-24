"This file sets up how Album and Song models look and behave in the Django admin site at /admin/"
from django.contrib import admin

from .models import Album, Genre, Song, SongLike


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
    list_display = ("title", "artist", "album", "genre_list", "is_published", "created_at")
    list_filter = ("is_published", "genres")
    search_fields = ("title", "artist__username", "album__title")
    filter_horizontal = ("genres",)
    readonly_fields = ("duration_seconds", "file_size", "mime_type", "created_at", "updated_at")

    def get_queryset(self, request):
        return super().get_queryset(request).prefetch_related("genres")

    @admin.display(description="Genres")
    def genre_list(self, song):
        return ", ".join(genre.name for genre in song.genres.all())


@admin.register(Genre)
class GenreAdmin(admin.ModelAdmin):
    """The fixed list musicians pick genres from: add or rename entries here."""

    list_display = ("name",)
    search_fields = ("name",)


@admin.register(SongLike)
class SongLikeAdmin(admin.ModelAdmin):
    list_display = ("user", "song", "created_at")
    search_fields = ("user__username", "song__title")
    raw_id_fields = ("user", "song")
    readonly_fields = ("created_at",)
