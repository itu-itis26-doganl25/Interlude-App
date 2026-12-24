"""
Signing an account out of the mobile app (JWT) on every device.
Used by account deletion (WBS-4.5) and the password change (FR-62).
"""

from rest_framework_simplejwt.token_blacklist.models import BlacklistedToken, OutstandingToken


def blacklist_refresh_tokens(user) -> None:
    """
    Every refresh token issued to `user` stops working. Access tokens already handed out
    still work until they expire (ACCESS_TOKEN_LIFETIME, 15 minutes).
    """
    for token in OutstandingToken.objects.filter(user=user):
        BlacklistedToken.objects.get_or_create(token=token)