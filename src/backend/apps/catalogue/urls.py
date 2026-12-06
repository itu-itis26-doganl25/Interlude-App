from rest_framework.routers import DefaultRouter

from .views import AlbumViewSet, SongViewSet

router = DefaultRouter()
router.register("albums", AlbumViewSet, basename="album")
router.register("songs", SongViewSet, basename="song")

# Combined search lives at /api/search/ (config/urls.py): it covers rooms and
# users too, not only the catalogue.
urlpatterns = router.urls
