"""
The call from Django to the Go media server's control endpoint (WBS-11.2).
Written before the code (test-first). A small local HTTP server plays Go.

Django signs a short-lived token with role "control" for one room; the Go
server only accepts playback commands with such a token (FR-34), so browsers
can no longer control playback directly.
"""
import json
import threading
import time
from http.server import BaseHTTPRequestHandler, HTTPServer

import jwt
import pytest

from apps.rooms import media

SECRET = "s" * 40


@pytest.fixture
def go_server(settings):
    """A local stand-in for the media server; records requests, answers with `reply`."""
    received = []
    state = {"status": 200, "reply": {"playing": True}, "delay": 0}

    class Handler(BaseHTTPRequestHandler):
        def do_POST(self):  # noqa: N802 (http.server naming)
            body = self.rfile.read(int(self.headers["Content-Length"]))
            received.append({
                "path": self.path,
                "auth": self.headers.get("Authorization", ""),
                "type": self.headers.get("Content-Type", ""),
                "body": json.loads(body),
            })
            time.sleep(state["delay"])
            payload = json.dumps(state["reply"]).encode()
            self.send_response(state["status"])
            self.send_header("Content-Type", "application/json")
            self.send_header("Content-Length", str(len(payload)))
            self.end_headers()
            self.wfile.write(payload)

        def log_message(self, *args):
            pass

    server = HTTPServer(("127.0.0.1", 0), Handler)
    thread = threading.Thread(target=server.serve_forever, daemon=True)
    thread.start()
    settings.MEDIA_SERVER_URL = f"http://127.0.0.1:{server.server_port}"
    settings.MEDIA_SERVER_INTERNAL_URL = ""
    settings.MEDIA_SERVER_SECRET = SECRET
    settings.MEDIA_CONTROL_TIMEOUT_SECONDS = 0.5
    yield received, state
    server.shutdown()
    server.server_close()


def test_command_is_posted_as_json_to_the_room(go_server):
    received, _ = go_server
    reply = media.send_control(3, {"action": "pause"})
    assert reply == {"playing": True}
    [request] = received
    assert request["path"] == "/rooms/3/control"
    assert request["type"] == "application/json"
    assert request["body"] == {"action": "pause"}


def test_command_carries_a_short_lived_control_token_for_that_room(go_server):
    received, _ = go_server
    media.send_control(3, {"action": "pause"})
    token = received[0]["auth"].removeprefix("Bearer ")
    claims = jwt.decode(token, SECRET, algorithms=["HS256"], audience=media.AUDIENCE)
    assert claims["role"] == "control"
    assert claims["room"] == 3
    assert claims["sub"]
    assert 0 < claims["exp"] - claims["iat"] <= 60


def test_internal_url_is_used_when_set(go_server, settings):
    """On Azure, Django can reach the media server privately, not through the public URL."""
    received, _ = go_server
    settings.MEDIA_SERVER_INTERNAL_URL, settings.MEDIA_SERVER_URL = (
        settings.MEDIA_SERVER_URL, "https://media.example.invalid",
    )
    media.send_control(3, {"action": "pause"})
    assert received[0]["path"] == "/rooms/3/control"


@pytest.mark.parametrize("status", [400, 401, 403, 409, 500, 502])
def test_error_responses_raise(go_server, status):
    _, state = go_server
    state["status"] = status
    with pytest.raises(media.MediaServerError):
        media.send_control(3, {"action": "pause"})


def test_unreachable_server_raises(settings):
    settings.MEDIA_SERVER_URL = "http://127.0.0.1:9"  # nothing listens on the discard port
    settings.MEDIA_SERVER_INTERNAL_URL = ""
    settings.MEDIA_SERVER_SECRET = SECRET
    settings.MEDIA_CONTROL_TIMEOUT_SECONDS = 0.5
    with pytest.raises(media.MediaServerError):
        media.send_control(3, {"action": "pause"})


def test_slow_server_times_out(go_server):
    _, state = go_server
    state["delay"] = 1.5  # longer than MEDIA_CONTROL_TIMEOUT_SECONDS
    started = time.monotonic()
    with pytest.raises(media.MediaServerError):
        media.send_control(3, {"action": "pause"})
    assert time.monotonic() - started < 1.4


def test_not_configured_raises(settings):
    settings.MEDIA_SERVER_SECRET = ""
    with pytest.raises(media.MediaServerError):
        media.send_control(3, {"action": "pause"})
