from django.urls import path

from . import views

app_name = "library"

urlpatterns = [
    path("", views.LibraryView.as_view(), name="overview"),
    path("songs/", views.LikedSongListView.as_view(), name="songs"),
    path("albums/", views.SavedAlbumListView.as_view(), name="albums"),
    path("albums/<int:pk>/", views.SavedAlbumView.as_view(), name="album"),
    path("playlists/", views.SavedPlaylistListView.as_view(), name="playlists"),
    path("playlists/<int:pk>/", views.SavedPlaylistView.as_view(), name="playlist"),
    path(
        "artist-playlists/", views.SavedArtistPlaylistListView.as_view(), name="artist-playlists"
    ),
    path(
        "artist-playlists/<int:pk>/", views.SavedArtistPlaylistView.as_view(),
        name="artist-playlist",
    ),
]
