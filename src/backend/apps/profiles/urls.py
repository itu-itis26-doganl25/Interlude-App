from django.urls import path

from . import views

app_name = "profiles"

urlpatterns = [
    path("me/", views.MyProfileView.as_view(), name="me"),
    path("<int:user_id>/", views.ProfileDetailView.as_view(), name="detail"),
]
