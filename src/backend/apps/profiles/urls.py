from django.urls import path

from . import views

app_name = "profiles"

urlpatterns = [
    path("me/", views.MyProfileView.as_view(), name="me"),
    path("<int:user_id>/", views.ProfileDetailView.as_view(), name="detail"),
    path("<int:user_id>/follow/", views.FollowView.as_view(), name="follow"),
    path("<int:user_id>/followers/", views.FollowersView.as_view(), name="followers"),
    path("<int:user_id>/following/", views.FollowingView.as_view(), name="following"),
]
