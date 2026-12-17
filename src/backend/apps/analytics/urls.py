from django.urls import path

from .views import (
    BrowseFeedView,
    DashboardView,
    ListenerStatsView,
    ListeningEventCreateView,
    ListeningHistoryView,
    PopularGenresView,
    RecentlyPlayedView,
    SongStatsView,
    StudioView,
    TrendingView,
    UpNextView,
)

app_name = "analytics"

urlpatterns = [
    path("events/", ListeningEventCreateView.as_view(), name="event-create"),
    path("dashboard/", DashboardView.as_view(), name="dashboard"),
    path("songs/<int:song_id>/", SongStatsView.as_view(), name="song-stats"),
    path("studio/", StudioView.as_view(), name="studio"),
    path("my-stats/", ListenerStatsView.as_view(), name="my-stats"),
    path("recently-played/", RecentlyPlayedView.as_view(), name="recently-played"),
    path("trending/", TrendingView.as_view(), name="trending"),
    path("popular-genres/", PopularGenresView.as_view(), name="popular-genres"),
    path("history/", ListeningHistoryView.as_view(), name="history"),
    path("browse/", BrowseFeedView.as_view(), name="browse"),
    path("up-next/", UpNextView.as_view(), name="up-next"),
]
