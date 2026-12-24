"""
Who is on the other end of a room WebSocket (WBS-10.1).

- Web: the Django session cookie. Because browsers send cookies to any page
  that opens a socket to us, the Origin header must be one of ALLOWED_HOSTS,
  so another site cannot open a socket as the logged-in user.
- Mobile: a JWT access token in the query string (?token=...), because a
  WebSocket cannot carry an Authorization header. A token is not sent
  automatically like a cookie, so the origin check is not needed.

Either way the consumer sees scope["user"]; it is AnonymousUser if login fails.
"""
from urllib.parse import parse_qs

from channels.auth import AuthMiddlewareStack
from channels.db import database_sync_to_async
from channels.security.websocket import AllowedHostsOriginValidator
from django.contrib.auth.models import AnonymousUser


@database_sync_to_async
def user_from_token(raw_token: str):
    from rest_framework_simplejwt.authentication import JWTAuthentication
    from rest_framework_simplejwt.exceptions import AuthenticationFailed, TokenError

    auth = JWTAuthentication()
    try:
        return auth.get_user(auth.get_validated_token(raw_token))
    except (TokenError, AuthenticationFailed):
        return AnonymousUser()


def query_token(scope) -> str | None:
    values = parse_qs(scope.get("query_string", b"").decode()).get("token")
    return values[0] if values else None


class RoomAuthMiddleware:
    def __init__(self, inner):
        self.with_token = inner
        self.with_session = AllowedHostsOriginValidator(AuthMiddlewareStack(inner))

    async def __call__(self, scope, receive, send):
        token = query_token(scope)
        if token is None:
            return await self.with_session(scope, receive, send)
        scope = dict(scope, user=await user_from_token(token))
        return await self.with_token(scope, receive, send)
