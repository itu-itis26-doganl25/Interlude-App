import pytest
from django.http import HttpResponse, JsonResponse
from django.test import RequestFactory
from rest_framework.exceptions import (
    NotAuthenticated,
    NotFound,
    PermissionDenied,
    ValidationError,
)
from rest_framework.test import APIClient

from config.exceptions import api_exception_handler
from config.middleware import ApiErrorMiddleware


@pytest.mark.parametrize(
    "exception,status,code",
    [
        (NotAuthenticated(), 401, "not_authenticated"),
        (PermissionDenied(), 403, "permission_denied"),
        (NotFound(), 404, "not_found"),
        (
            NotFound("Invitation required.", code="room_private"),
            404,
            "room_private",
        ),
    ],
)
def test_exception_error_format(exception, status, code):
    response = api_exception_handler(exception, {})

    assert response.status_code == status
    assert set(response.data) == {"error"}
    assert set(response.data["error"]) == {"code", "message"}
    assert response.data["error"]["code"] == code
    assert response.data["error"]["message"]


def test_nested_validation_error():
    exception = ValidationError({
        "name": ["Required."],
        "profile": {"email": ["Invalid email."]},
    })

    response = api_exception_handler(exception, {})

    assert response.status_code == 400
    error = response.data["error"]
    assert error["code"] == "validation_error"
    assert "name: Required." in error["message"]
    assert "profile.email: Invalid email." in error["message"]

def test_validation_error_includes_field_errors():
    exception = ValidationError({
        "email": ["A user with this email already exists."],
        "password": ["This password is too common."],
    })

    response = api_exception_handler(exception, {})

    error = response.data["error"]
    assert error["fields"] == {
        "email": ["A user with this email already exists."],
        "password": ["This password is too common."],
    }
    # The joined message stays for clients that only show one line.
    assert "email: A user with this email already exists." in error["message"]


def test_validation_error_without_fields_has_no_fields_key():
    response = api_exception_handler(ValidationError("Something is wrong."), {})

    assert "fields" not in response.data["error"]

def test_unhandled_exception_is_not_swallowed():
    assert api_exception_handler(RuntimeError("Unexpected"), {}) is None


def test_middleware_preserves_success():
    original = JsonResponse({"id": 42})
    middleware = ApiErrorMiddleware(lambda request: original)

    assert middleware(RequestFactory().get("/api/example/")) is original


def test_middleware_ignores_non_api_paths():
    original = HttpResponse("Admin error", status=403)
    middleware = ApiErrorMiddleware(lambda request: original)

    assert middleware(RequestFactory().get("/admin/")) is original


def test_middleware_preserves_existing_error_envelope():
    original = JsonResponse(
        {"error": {"code": "room_full", "message": "Room is full."}},
        status=409,
    )

    middleware = ApiErrorMiddleware(lambda request: original)

    assert middleware(RequestFactory().get("/api/rooms/")) is original


def test_middleware_normalizes_direct_error_response():
    original = JsonResponse(
        {"detail": "Permission denied."},
        status=403,
    )

    middleware = ApiErrorMiddleware(lambda request: original)
    response = middleware(RequestFactory().get("/api/example/"))

    import json

    assert response.status_code == 403
    assert json.loads(response.content) == {
        "error": {
            "code": "permission_denied",
            "message": "Permission denied.",
        }
    }


def test_middleware_hides_internal_error_details():
    original = HttpResponse(
        "Internal database details",
        status=500,
    )

    middleware = ApiErrorMiddleware(lambda request: original)
    response = middleware(RequestFactory().get("/api/example/"))

    assert response.status_code == 500
    assert b"server_error" in response.content
    assert b"Internal database details" not in response.content


def test_middleware_preserves_authentication_header():
    original = HttpResponse("Unauthorized", status=401)
    original["WWW-Authenticate"] = 'Bearer realm="api"'

    middleware = ApiErrorMiddleware(lambda request: original)
    response = middleware(RequestFactory().get("/api/example/"))

    assert response.status_code == 401
    assert response["WWW-Authenticate"] == 'Bearer realm="api"'


def test_unknown_api_route_returns_json(settings):
    settings.DEBUG = False

    response = APIClient().get("/api/nonexistent-endpoint/")

    assert response.status_code == 404
    assert response.json()["error"]["code"] == "not_found"


@pytest.mark.django_db
def test_protected_endpoint_returns_standard_error():
    response = APIClient().get("/api/playlists/")

    assert response.status_code == 401
    assert response.json()["error"]["code"] == "not_authenticated"
    assert response.has_header("WWW-Authenticate")


def test_middleware_keeps_a_deliberate_service_unavailable_error():
    """A 503 the API raised on purpose keeps its code, so clients know to retry."""
    original = JsonResponse(
        {"error": {"code": "storage_unavailable", "message": "Try again later."}},
        status=503,
    )

    middleware = ApiErrorMiddleware(lambda request: original)

    assert middleware(RequestFactory().get("/api/example/")) is original


def test_middleware_hides_other_5xx_details():
    original = HttpResponse("Bad gateway from upstream proxy 10.0.0.4", status=502)

    middleware = ApiErrorMiddleware(lambda request: original)
    response = middleware(RequestFactory().get("/api/example/"))

    assert response.status_code == 502
    assert b"server_error" in response.content
    assert b"10.0.0.4" not in response.content


def test_middleware_hides_crash_details_even_in_an_envelope():
    original = JsonResponse(
        {"error": {"code": "db_error", "message": "relation users does not exist"}},
        status=500,
    )

    middleware = ApiErrorMiddleware(lambda request: original)
    response = middleware(RequestFactory().get("/api/example/"))

    assert response.status_code == 500
    assert b"server_error" in response.content
    assert b"relation users" not in response.content
