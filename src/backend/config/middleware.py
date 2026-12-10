"""Fallback error normalization for HTTP API responses (WBS-1.6)."""

import json
from http import HTTPStatus

from django.http import JsonResponse

from .exceptions import STATUS_CODES, flatten_errors


class ApiErrorMiddleware:
    def __init__(self, get_response):
        self.get_response = get_response

    def __call__(self, request):
        response = self.get_response(request)

        if not request.path.startswith("/api/"):
            return response

        status = response.status_code

        if status < 400:
            return response

        data = getattr(response, "data", None)
        content_type = response.get("Content-Type", "")

        if data is None and not response.streaming and "application/json" in content_type:
            try:
                data = json.loads(response.content)
            except (ValueError, UnicodeError):
                data = None

        code = STATUS_CODES.get(status, "request_error")

        try:
            message = HTTPStatus(status).phrase
        except ValueError:
            message = "Request failed."

        error = data.get("error") if isinstance(data, dict) else None
        has_envelope = (
            isinstance(error, dict)
            and isinstance(error.get("code"), str)
            and isinstance(error.get("message"), str)
        )

        # Crashes (500) never show details. Other 5xx errors keep an envelope the
        # API wrote on purpose (e.g. 503 storage_unavailable), so clients can
        # tell "try again later" from a crash; anything else is hidden too.
        if status == 500 or (status > 500 and not has_envelope):
            code = "server_error"
            message = "An internal server error occurred."
        elif isinstance(data, dict):
            if has_envelope:
                if "application/json" in content_type:
                    return response

                code = error["code"]
                message = error["message"]
            else:
                detail = data.get("detail", data.get("message", data))

                if isinstance(data.get("code"), str):
                    code = data["code"]
                elif hasattr(detail, "code"):
                    code = str(detail.code)

                message = "; ".join(flatten_errors(detail)) or message

        normalized = JsonResponse(
            {"error": {"code": code, "message": message}},
            status=status,
        )

        excluded_headers = {
            "content-type",
            "content-length",
            "content-encoding",
            "content-disposition",
            "etag",
            "content-md5",
            "digest",
        }

        for key, value in response.items():
            if key.lower() not in excluded_headers:
                normalized[key] = value

        normalized.cookies.update(response.cookies)
        return normalized
