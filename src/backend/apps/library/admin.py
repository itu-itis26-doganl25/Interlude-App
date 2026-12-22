from django.contrib import admin

from .models import SavedAlbum, SavedArtistPlaylist, SavedPlaylist


@admin.register(SavedAlbum)
class SavedAlbumAdmin(admin.ModelAdmin):
    list_display = ("user", "album", "created_at")
    search_fields = ("user__username", "album__title")
    raw_id_fields = ("user", "album")
    readonly_fields = ("created_at",)


@admin.register(SavedPlaylist)
class SavedPlaylistAdmin(admin.ModelAdmin):
    list_display = ("user", "playlist", "created_at")
    search_fields = ("user__username", "playlist__name")
    raw_id_fields = ("user", "playlist")
    readonly_fields = ("created_at",)


@admin.register(SavedArtistPlaylist)
class SavedArtistPlaylistAdmin(admin.ModelAdmin):
    list_display = ("user", "artist", "created_at")
    search_fields = ("user__username", "artist__username")
    raw_id_fields = ("user", "artist")
    readonly_fields = ("created_at",)
