from django.urls import path
from rest_framework.routers import DefaultRouter

from .search import CombinedSearchView
from .views import AlbumViewSet, SongViewSet

router = DefaultRouter()
router.register("albums", AlbumViewSet, basename="album")
router.register("songs", SongViewSet, basename="song")

urlpatterns = [
    path("search/", CombinedSearchView.as_view(), name="catalogue-search"),
    *router.urls,
]
