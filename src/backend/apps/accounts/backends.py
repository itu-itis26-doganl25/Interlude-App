"""
Owner: Sudenaz. Log in with a username or an e-mail address (FR-05, WBS-2.1).

Django's authenticate() calls this backend for every login path: the web session
login, the mobile token login and the Django admin, so the rule lives in one place.
"""

from django.contrib.auth.backends import ModelBackend

from .models import User


class EmailOrUsernameBackend(ModelBackend):
    def authenticate(self, request, username=None, password=None, **kwargs):
        if username is None:
            username = kwargs.get(User.USERNAME_FIELD)
        if username and "@" in username:
            match = User.objects.filter(email__iexact=username.strip()).first()
            if match is not None:
                username = match.get_username()
        # ModelBackend still checks the password, is_active and timing-safe lookups.
        return super().authenticate(request, username=username, password=password, **kwargs)
