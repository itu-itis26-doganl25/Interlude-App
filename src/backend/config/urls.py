from django.conf import settings
from django.conf.urls.static import static
from django.contrib import admin
from django.http import JsonResponse
from django.urls import include, path
from drf_spectacular.views import SpectacularAPIView, SpectacularSwaggerView

from apps.catalogue.search import CombinedSearchView
from apps.catalogue.streaming import StreamUrlsView
from apps.profiles.views import FriendsView, PrivacySettingsView


def health(request):
    """Liveness check used by CI smoke tests and Azure health probes."""
    return JsonResponse({"status": "ok"})


urlpatterns = [
    path("admin/", admin.site.urls),
    path("api/health/", health, name="health"),
    path("api/schema/", SpectacularAPIView.as_view(), name="schema"),
    path("api/docs/", SpectacularSwaggerView.as_view(url_name="schema"), name="swagger-ui"),
    path("api/auth/", include("apps.accounts.urls")),  # WBS-2.1
    path("api/profiles/", include("apps.profiles.urls")),  # WBS-4.1
    path("api/me/friends/", FriendsView.as_view(), name="me-friends"),  # WBS-4.3
    path("api/me/privacy/", PrivacySettingsView.as_view(), name="me-privacy"),  # WBS-10.3
    path("api/playlists/", include("apps.playlists.urls")),  # WBS-8.3
    path("api/library/", include("apps.library.urls")),  # saved albums/playlists
    # Each app adds its own routes here as it is built, e.g.
    path("api/catalogue/", include("apps.catalogue.urls")),   # WBS-5.1
    path("api/search/", CombinedSearchView.as_view(), name="search"),  # WBS-7.1
    path("api/stream-urls/", StreamUrlsView.as_view(), name="stream-urls"),  # WBS-8.1
    path("api/rooms/", include("apps.rooms.urls")),   # WBS-9.1
    path("api/analytics/", include("apps.analytics.urls")),  # WBS-12.1 / 12.2
    path("api-auth/", include("rest_framework.urls")),   # login/logout for the browsable API
    # to try 
    path("api/reports/", include("apps.moderation.urls")),  # WBS-3.3
]

if settings.DEBUG:
    urlpatterns += static(settings.MEDIA_URL, document_root=settings.MEDIA_ROOT)