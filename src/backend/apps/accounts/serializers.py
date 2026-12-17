"""
Owner: Sudenaz. Serializers for registration, login and the current user (WBS-2.1).
"""

from django.contrib.auth import authenticate
from django.contrib.auth.password_validation import validate_password
from django.core.exceptions import ValidationError as DjangoValidationError
from rest_framework import serializers
from rest_framework_simplejwt.serializers import TokenObtainPairSerializer

from .models import SELF_REGISTRATION_ROLES, Role, User


def avatar_url(user, request=None) -> str | None:
    """Full URL of the user's avatar, or None. Azure storage returns time-limited URLs."""
    if not user.avatar:
        return None
    url = user.avatar.url
    return request.build_absolute_uri(url) if request is not None else url


class UserSerializer(serializers.ModelSerializer):
    """The signed-in user, returned by register, both logins and /me."""

    avatar_url = serializers.SerializerMethodField()
    created_at = serializers.DateTimeField(source="date_joined", read_only=True)

    class Meta:
        model = User
        fields = ("id", "username", "email", "role", "display_name", "avatar_url", "created_at")
        read_only_fields = fields

    def get_avatar_url(self, user) -> str | None:
        return avatar_url(user, self.context.get("request"))


class RegisterSerializer(serializers.ModelSerializer):
    password = serializers.CharField(write_only=True, style={"input_type": "password"})
    role = serializers.ChoiceField(choices=SELF_REGISTRATION_ROLES)  # admin is not allowed

    class Meta:
        model = User
        fields = ("id", "username", "email", "password", "role", "display_name")
        read_only_fields = ("id",)
        extra_kwargs = {
            # The mobile app signs up with a display name only; the server then
            # picks the username. The web form may still send one.
            "username": {"required": False},
            "display_name": {"required": False, "allow_blank": False, "min_length": 2},
        }

    def validate_email(self, value):
        email = value.strip().lower()
        if User.objects.filter(email__iexact=email).exists():
            raise serializers.ValidationError("A user with this e-mail already exists.")
        return email

    def validate(self, attrs):
        if not attrs.get("username"):
            attrs["username"] = User.objects.generate_username(attrs["email"])

        # Validate the password using Django's built-in validators.
        # A temporary, unsaved user lets the similarity check compare the
        # password with the username and e-mail.
        candidate = User(username=attrs["username"], email=attrs["email"])
        try:
            validate_password(attrs["password"], user=candidate)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"password": list(exc.messages)}) from exc
        return attrs

    def create(self, validated_data):
        # create_user hashes the password (Argon2) instead of storing it as text.
        return User.objects.create_user(**validated_data)

    def to_representation(self, instance):
        return UserSerializer(instance, context=self.context).data


class LoginSerializer(serializers.Serializer):
    username = serializers.CharField(help_text="Username or e-mail address.")
    password = serializers.CharField(write_only=True, style={"input_type": "password"})

    default_error_messages = {
        "invalid_credentials": "Invalid username or password.",
    }

    def validate(self, attrs):
        # EmailOrUsernameBackend (backends.py) accepts an e-mail here too.
        user = authenticate(
            self.context.get("request"),
            username=attrs["username"].strip(),
            password=attrs["password"],
        )
        if user is None:
            # Same message for unknown user, wrong password and deactivated account (FR-06).
            self.fail("invalid_credentials")

        attrs["user"] = user
        return attrs


class TokenObtainPairWithUserSerializer(TokenObtainPairSerializer):
    """Mobile login: the tokens plus the user, so the app needs no extra /me call."""

    def validate(self, attrs):
        data = super().validate(attrs)
        data["user"] = UserSerializer(self.user, context=self.context).data
        return data


class AdminUserSerializer(serializers.ModelSerializer):
    """What admins see about any account, and the two things they may change (FR-10)."""

    class Meta:
        model = User
        fields = (
            "id", "username", "email", "role", 
            "copyright_banned_at", "is_active", "date_joined", "last_login"
        )
        read_only_fields = (
            "id", "username", "email", "copyright_banned_at", "date_joined", "last_login"
        )

    def validate(self, attrs):
        # UC-04 E1: an admin can't lock themselves out, so there's always an admin.
        if self.instance == self.context["request"].user:
            if attrs.get("role", Role.ADMIN) != Role.ADMIN:
                raise serializers.ValidationError(
                    {"role": "You cannot remove your own admin role."}
                )
            if attrs.get("is_active") is False:
                raise serializers.ValidationError(
                    {"is_active": "You cannot deactivate your own account."}
                )
        # UC-22 E2: an account closed by a copyright takedown stays closed.
        if self.instance and self.instance.copyright_banned_at and attrs.get("is_active"):
            raise serializers.ValidationError(
                {"is_active": "This account was closed for a copyright violation "
                "               and cannot be reactivated."}
            )
        return attrs


class DeleteAccountSerializer(serializers.Serializer):
    """FR-63: deleting the account needs the current password."""

    password = serializers.CharField(write_only=True, trim_whitespace=False)

    def validate_password(self, value):
        if not self.context["request"].user.check_password(value):
            raise serializers.ValidationError("Incorrect password.")
        return value


class ChangePasswordSerializer(serializers.Serializer):
    """POST /api/auth/password/: the current password, then a new one (FR-62)."""

    current_password = serializers.CharField(
        write_only=True, trim_whitespace=False, style={"input_type": "password"}
    )
    new_password = serializers.CharField(
        write_only=True, trim_whitespace=False, style={"input_type": "password"}
    )

    def validate_current_password(self, value):
        if not self.context["request"].user.check_password(value):
            raise serializers.ValidationError("Incorrect password.")
        return value

    def validate(self, attrs):
        if attrs["new_password"] == attrs["current_password"]:
            raise serializers.ValidationError(
                {"new_password": "Choose a password different from your current one."}
            )
        # The same rules as registration (length, common passwords, similar to the username).
        try:
            validate_password(attrs["new_password"], user=self.context["request"].user)
        except DjangoValidationError as exc:
            raise serializers.ValidationError({"new_password": list(exc.messages)}) from exc
        return attrs


class NewTokensSerializer(serializers.Serializer):
    """The mobile app's new token pair after a password change."""

    access = serializers.CharField()
    refresh = serializers.CharField()


class ChangeEmailSerializer(serializers.Serializer):
    """POST /api/auth/email/: a new address, confirmed with the password (FR-62)."""

    email = serializers.EmailField()
    password = serializers.CharField(
        write_only=True, trim_whitespace=False, style={"input_type": "password"}
    )

    def validate_email(self, value):
        email = value.strip().lower()
        user = self.context["request"].user
        if email == user.email:
            raise serializers.ValidationError("This is already your e-mail address.")
        # Same rule as registration: addresses are unique regardless of case.
        if User.objects.filter(email__iexact=email).exclude(pk=user.pk).exists():
            raise serializers.ValidationError("A user with this e-mail already exists.")
        return email

    def validate_password(self, value):
        if not self.context["request"].user.check_password(value):
            raise serializers.ValidationError("Incorrect password.")
        return value