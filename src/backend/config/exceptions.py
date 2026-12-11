"""Shared REST API error conventions (WBS-1.6)."""

from rest_framework.exceptions import ValidationError
from rest_framework.views import exception_handler

STATUS_CODES = {
    400: "bad_request",
    401: "not_authenticated",
    403: "permission_denied",
    404: "not_found",
    405: "method_not_allowed",
    406: "not_acceptable",
    409: "conflict",
    415: "unsupported_media_type",
    429: "throttled",
    500: "server_error",
    503: "service_unavailable",
}


def flatten_errors(data, prefix=""):
    """Convert nested validation errors into readable messages."""
    messages = []

    if isinstance(data, dict):
        for key, value in data.items():
            field = f"{prefix}.{key}" if prefix else str(key)
            messages.extend(flatten_errors(value, field))
    elif isinstance(data, list):
        for value in data:
            messages.extend(flatten_errors(value, prefix))
    else:
        message = str(data)
        messages.append(f"{prefix}: {message}" if prefix else message)

    return messages


def api_exception_handler(exc, context):
    """Normalize DRF errors while preserving status codes and headers."""
    response = exception_handler(exc, context)

    if response is None:
        return None

    data = response.data
    code = STATUS_CODES.get(response.status_code, "request_error")
    fields = None

    if isinstance(exc, ValidationError):
        code = "validation_error"
        message = "; ".join(flatten_errors(data))
        if isinstance(data, dict):
            fields = data
    elif isinstance(data, dict):
        detail = data.get("detail")
        explicit_code = data.get("code")

        if isinstance(explicit_code, str):
            code = str(explicit_code)
        elif detail is not None and hasattr(detail, "code"):
            code = str(detail.code)
        elif getattr(exc, "default_code", None):
            code = str(exc.default_code)

        if detail is not None:
            message = "; ".join(flatten_errors(detail))
        else:
            message = "; ".join(flatten_errors(data))
    else:
        message = "; ".join(flatten_errors(data))

    response.data = {
        "error": {
            "code": code,
            "message": message or "Request failed.",
        }

    }
    if fields is not None:
        response.data["error"]["fields"] = fields

    return response
