from django.urls import path
from rest_framework.routers import SimpleRouter
from rest_framework_simplejwt.views import TokenBlacklistView, TokenRefreshView

from . import views

app_name = "auth"

router = SimpleRouter()
router.register("users", views.UserAdminViewSet, basename="user")

urlpatterns = [
    # Web (session cookie)
    path("register/", views.RegisterView.as_view(), name="register"),
    path("login/", views.LoginView.as_view(), name="login"),
    path("logout/", views.LogoutView.as_view(), name="logout"),
    path("me/", views.MeView.as_view(), name="me"),
    # Settings (web and mobile)
    path("password/", views.ChangePasswordView.as_view(), name="password"),
    path("email/", views.ChangeEmailView.as_view(), name="email"),
    # Mobile (JWT)
    path("token/", views.TokenObtainView.as_view(), name="token"),
    path("token/refresh/", TokenRefreshView.as_view(), name="token-refresh"),
    path("token/logout/", TokenBlacklistView.as_view(), name="token-logout"),
] + router.urls