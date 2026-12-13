"""
Owner: Sudenaz. Registration, login and logout endpoints (WBS-2.1).
Web clients use the session endpoints; the mobile app uses the token endpoints in urls.py.
"""

from django.contrib.auth import login, logout
from drf_spectacular.utils import extend_schema
from rest_framework import generics, mixins, permissions, status, viewsets
from rest_framework.exceptions import PermissionDenied
from rest_framework.response import Response
from rest_framework.views import APIView
from rest_framework_simplejwt.views import TokenObtainPairView

from .deletion import delete_account
from .models import User
from .permissions import IsPlatformAdmin
from .serializers import (
    AdminUserSerializer,
    DeleteAccountSerializer,
    LoginSerializer,
    RegisterSerializer,
    TokenObtainPairWithUserSerializer,
    UserSerializer,
)


class RegisterView(generics.CreateAPIView):
    """Create a listener or musician account (FR-03, FR-04)."""

    serializer_class = RegisterSerializer
    permission_classes = [permissions.AllowAny]


class LoginView(generics.GenericAPIView):
    """Web login: checks the credentials and starts a session cookie (FR-05, FR-06)."""

    serializer_class = LoginSerializer
    permission_classes = [permissions.AllowAny]

    @extend_schema(responses=UserSerializer)
    def post(self, request):
        serializer = self.get_serializer(data=request.data)
        serializer.is_valid(raise_exception=True)
        user = serializer.validated_data["user"]
        login(request, user)
        return Response(UserSerializer(user).data)


class LogoutView(APIView):
    """Web logout: ends the session (FR-07)."""

    permission_classes = [permissions.IsAuthenticated]

    @extend_schema(request=None, responses={204: None})
    def post(self, request):
        logout(request)
        return Response(status=status.HTTP_204_NO_CONTENT)


class MeView(generics.RetrieveAPIView):
    """The logged-in user and their role (FR-01); DELETE removes the account (FR-63)."""

    serializer_class = UserSerializer
    permission_classes = [permissions.IsAuthenticated]

    def get_object(self):
        return self.request.user

    @extend_schema(request=DeleteAccountSerializer, responses={204: None})
    def delete(self, request):
        user = request.user
        if user.is_platform_admin:
            # UC-04 E1: the platform must never be left without an admin.
            raise PermissionDenied(
                "Admin accounts cannot be deleted here." \
                " Ask another admin to change your role first."
            )
        serializer = DeleteAccountSerializer(data=request.data, context={"request": request})
        serializer.is_valid(raise_exception=True)

        delete_account(user)
        logout(request)  # ends the web session; the browser's cookie is no longer valid
        return Response(status=status.HTTP_204_NO_CONTENT)
    

class TokenObtainView(TokenObtainPairView):
    """Mobile login: username or e-mail; returns access, refresh and the user (FR-05)."""

    serializer_class = TokenObtainPairWithUserSerializer


class UserAdminViewSet(
    mixins.ListModelMixin,
    mixins.RetrieveModelMixin,
    mixins.UpdateModelMixin,
    viewsets.GenericViewSet,
):
    """Admin user management: list accounts, change roles, deactivate/reactivate (FR-10, UC-04)."""

    queryset = User.objects.order_by("username")
    serializer_class = AdminUserSerializer
    permission_classes = [IsPlatformAdmin]
    http_method_names = ["get", "patch", "head", "options"]