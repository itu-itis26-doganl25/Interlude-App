"""
Access to the room audio media server (src/server, WBS-9.1 / 11.2).

Participants get a short-lived JWT signed with MEDIA_SERVER_SECRET, which only
Django and the media server know. The media server checks the signature, the
audience and the expiry before it streams a room's audio to someone.

Playback commands (WBS-11.2) go from Django to the media server with a token
whose role is "control"; listener tokens cannot control playback (FR-34).
"""
import json
import urllib.error
import urllib.request
from datetime import timedelta

import jwt
from django.conf import settings
from django.utils import timezone

AUDIENCE = "interlude-media"  # so login tokens and media tokens can't be swapped


def is_configured() -> bool:
    return bool(settings.MEDIA_SERVER_SECRET)


def issue_access(room, user) -> dict | None:
    """Media server URL plus a token for `user` in `room`, or None if not configured."""
    if not is_configured():
        return None
    now = timezone.now()
    expires_at = now + timedelta(seconds=settings.MEDIA_TOKEN_TTL_SECONDS)
    token = jwt.encode(
        {
            "sub": str(user.id),
            "name": user.username,
            "room": room.id,
            "aud": AUDIENCE,
            "iat": now,
            "exp": expires_at,
        },
        settings.MEDIA_SERVER_SECRET,
        algorithm="HS256",
    )
    return {"url": settings.MEDIA_SERVER_URL, "token": token, "expires_at": expires_at}


CONTROL_TOKEN_SECONDS = 30


class MediaServerError(Exception):
    """The media server is not configured, not reachable, or refused a command."""


class NothingLoaded(MediaServerError):
    """The media server has no song for the room: it restarted and forgot it."""


def control_token(room_id: int) -> str:
    now = timezone.now()
    return jwt.encode(
        {
            "sub": "django",
            "role": "control",
            "room": room_id,
            "aud": AUDIENCE,
            "iat": now,
            "exp": now + timedelta(seconds=CONTROL_TOKEN_SECONDS),
        },
        settings.MEDIA_SERVER_SECRET,
        algorithm="HS256",
    )


def send_control(room_id: int, command: dict) -> dict:
    """
    Send a playback command to the room on the media server and return the
    room state it replies with. Raises MediaServerError on any failure.
    """
    if not is_configured():
        raise MediaServerError("MEDIA_SERVER_SECRET is not set")
    base = (settings.MEDIA_SERVER_INTERNAL_URL or settings.MEDIA_SERVER_URL).rstrip("/")
    request = urllib.request.Request(
        f"{base}/rooms/{room_id}/control",
        data=json.dumps(command).encode(),
        method="POST",
        headers={
            "Content-Type": "application/json",
            "Authorization": f"Bearer {control_token(room_id)}",
        },
    )
    try:
        with urllib.request.urlopen(  # noqa: S310 (our own configured server)
            request, timeout=settings.MEDIA_CONTROL_TIMEOUT_SECONDS
        ) as response:
            return json.loads(response.read() or b"{}")
    except urllib.error.HTTPError as exc:
        if exc.code == 409:
            raise NothingLoaded(str(exc)) from exc
        raise MediaServerError(str(exc)) from exc
    except (urllib.error.URLError, TimeoutError, OSError, ValueError) as exc:
        raise MediaServerError(str(exc)) from exc
