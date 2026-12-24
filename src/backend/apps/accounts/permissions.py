"""
Owner: C (Sudenaz). Shared role permissions for every app (WBS-3.1, FR-09).

All checks run on the server; hiding buttons in the frontend is not protection (NFR-02).
Combine them with DRF's | and & operators, e.g. ``permission_classes = [IsMusician | ReadOnly]``.
"""

from rest_framework.permissions import SAFE_METHODS, BasePermission

from .models import Role


class HasRole(BasePermission):
    """Base class: allow logged-in users whose role is in ``allowed_roles``."""

    allowed_roles: tuple[str, ...] = ()

    def has_permission(self, request, view) -> bool:
        user = request.user
        return bool(user and user.is_authenticated and user.has_role(*self.allowed_roles))


class IsMusician(HasRole):
    allowed_roles = (Role.MUSICIAN,)
    message = "Only musicians can do this."


class IsPlatformAdmin(HasRole):
    allowed_roles = (Role.ADMIN,)
    message = "Only admins can do this."


class ReadOnly(BasePermission):
    """Allow only safe methods (GET, HEAD, OPTIONS)."""

    def has_permission(self, request, view) -> bool:
        return request.method in SAFE_METHODS


class IsOwnerOrAdmin(BasePermission):
    """
    Object level: anyone may read; only the owner or an admin may change.
    The view names its owner field with ``owner_field`` (default ``"owner"``),
    e.g. ``owner_field = "artist"`` for songs and albums.
    """

    message = "You can only change your own content."

    def has_object_permission(self, request, view, obj) -> bool:
        if request.method in SAFE_METHODS:
            return True
        user = request.user
        if not (user and user.is_authenticated):
            return False
        owner_field = getattr(view, "owner_field", "owner")
        return getattr(obj, f"{owner_field}_id") == user.id or user.is_platform_admin