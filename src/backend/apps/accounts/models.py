"""
Owner: C (Sudenaz). Custom user with exactly one role (WBS-1.4).
Registration (WBS-2.x), permissions (WBS-3.1) and profiles (WBS-4.x) build on it.
"""

import re
import uuid
from pathlib import Path

from django.contrib.auth.models import AbstractUser
from django.contrib.auth.models import UserManager as DjangoUserManager
from django.db import models


class Role(models.TextChoices):
    LISTENER = "listener", "Listener"
    MUSICIAN = "musician", "Musician"
    ADMIN = "admin", "Admin"


SELF_REGISTRATION_ROLES = (Role.LISTENER, Role.MUSICIAN)


def avatar_upload_path(instance, filename: str) -> str:
    """avatars/<user id>/<random>.jpg: the original file name is never used."""
    return f"avatars/{instance.pk}/{uuid.uuid4().hex}{Path(filename).suffix.lower()}"


class UserManager(DjangoUserManager):
    def create_user(self, username, email=None, password=None, **extra_fields):
        extra_fields.setdefault("role", Role.LISTENER)
        return super().create_user(username, email, password, **extra_fields)

    def create_superuser(self, username, email=None, password=None, **extra_fields):
        extra_fields.setdefault("role", Role.ADMIN)
        if extra_fields["role"] != Role.ADMIN:
            raise ValueError("Superuser must have role=admin.")
        return super().create_superuser(username, email, password, **extra_fields)

    def generate_username(self, email: str) -> str:
        """Pick a free username from the e-mail's local part.

        Used when someone signs up with a display name only (the mobile app, WBS-2.1).
        """
        base = re.sub(r"[^\w.+-]", "", email.split("@")[0].lower())[:30] or "user"
        candidate, number = base, 1
        while self.filter(username__iexact=candidate).exists():
            number += 1
            candidate = f"{base}{number}"
        return candidate

    def listeners(self):
        return self.filter(role=Role.LISTENER)

    def musicians(self):
        return self.filter(role=Role.MUSICIAN)

    def admins(self):
        return self.filter(role=Role.ADMIN)


class User(AbstractUser):
    Role = Role  # keeps `User.Role.MUSICIAN` working (used in conftest.py)

    email = models.EmailField(unique=True)
    role = models.CharField(
        max_length=16, choices=Role.choices, default=Role.LISTENER, db_index=True
    )
    # The name other people see. Unlike the username it is free text and not unique;
    # it is never empty because save() falls back to the username.
    display_name = models.CharField(max_length=40, blank=True)
    # Profile fields (WBS-4.1). They live on the user because the avatar is shown
    # wherever a person appears, and bio/links are too small for a separate table.
    avatar = models.FileField(upload_to=avatar_upload_path, blank=True)
    bio = models.CharField(max_length=160, blank=True)
    links = models.JSONField(default=list, blank=True)  # musicians: [{"label", "url"}]
    # Privacy (WBS-10.3): whether friends see what this person is listening to now.
    show_listening_now = models.BooleanField(default=True)
    # Settings (WBS-4.6, FR-62): whether others see this person's recently played songs.
    show_recently_played = models.BooleanField(default=True)
    # Playback preferences, kept on the account so every device starts the same way.
    autoplay = models.BooleanField(default=True)
    data_saver = models.BooleanField(default=False)
    # Set when an admin removes this user's content for copyright (WBS-3.3). The account is
    # deactivated with it and can never be reactivated (FR-11, UC-22 E2).
    copyright_banned_at = models.DateTimeField(null=True, blank=True)

    objects = UserManager()

    class Meta(AbstractUser.Meta):
        constraints = [
            models.CheckConstraint(
                condition=models.Q(role__in=Role.values),
                name="accounts_user_role_valid",
            ),
            # A copyright ban is permanent: a banned account is never active (FR-11, UC-22 E2).
            models.CheckConstraint(
                condition=models.Q(copyright_banned_at__isnull=True) | models.Q(is_active=False),
                name="accounts_user_banned_is_inactive",
            ),
        ]

    def __str__(self) -> str:
        return self.username

    def save(self, *args, **kwargs):
        if self.email:
            self.email = self.email.strip().lower()
        if not self.display_name:
            self.display_name = self.username[:40]
        # The role is the single source of truth: superusers are always admins,
        # and only admins can open the Django admin site.
        if self.is_superuser:
            self.role = Role.ADMIN
        self.is_staff = self.role == Role.ADMIN

        update_fields = kwargs.get("update_fields")
        if update_fields is not None and {"role", "is_superuser"} & set(update_fields):
            kwargs["update_fields"] = set(update_fields) | {"role", "is_staff"}
        super().save(*args, **kwargs)

    # --- role helpers (used by the permission classes in WBS-3.1) ---
    def has_role(self, *roles) -> bool:
        return self.role in roles

    @property
    def is_listener(self) -> bool:
        return self.role == Role.LISTENER

    @property
    def is_musician(self) -> bool:
        return self.role == Role.MUSICIAN

    @property
    def is_platform_admin(self) -> bool:
        return self.role == Role.ADMIN
