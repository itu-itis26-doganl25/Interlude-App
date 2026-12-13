# Interlude — Backend

Django + Django REST Framework backend for the Interlude social music app.

## Quick start

```bash
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\activate
pip install -r requirements-dev.txt
cp .env.example .env               # then set SECRET_KEY

python manage.py makemigrations accounts catalogue rooms analytics
python manage.py migrate
python manage.py createsuperuser
python manage.py runserver
```

- API docs (Swagger): http://127.0.0.1:8000/api/docs/
- `runserver` also serves WebSockets (Daphne), e.g. `ws://127.0.0.1:8000/ws/rooms/<id>/`
- Admin: http://127.0.0.1:8000/admin/
- Health check: http://127.0.0.1:8000/api/health/

Run tests with coverage: `pytest`
Lint: `ruff check .`

### Optional: PostgreSQL and Azure Blob emulator

```bash
docker compose up -d
```
Then uncomment `DATABASE_URL` and `AZURE_CONNECTION_STRING` in `.env`.
Without them, the app uses SQLite and stores media on local disk.

## Project layout

| App | Owner | WBS | Contents |
|---|---|---|---|
| `config/` | A, B | 1.4 | settings, URLs, WSGI/ASGI |
| `apps/accounts` | C | 2.x, 3.1, 4.x | custom `User` with `role` |
| `apps/catalogue` | A | 5–8 | `Album`, `Song`, upload validation |
| `apps/rooms` | D | 9–11 | `Room`, participants, REST API and room WebSocket (`ws/rooms/<id>/`); see `apps/rooms/README.md` |
| `apps/analytics` | E | 12 | `ListeningEvent` (stub) |
| `apps/profiles` | C | 4.x | profile view/edit, follows; see the profile API |
| `apps/moderation` | C | 3.3 | copyright reports and takedowns; see `apps/moderation/README.md` |

## Conventions

- Configuration comes only from environment variables / `.env`. No secrets in Git.
- Media files are stored under random names (`audio/<artist_id>/<uuid>.mp3`).
  In Azure the container is private and every URL is time-limited.
- A song can be published only after the musician confirms they hold the rights.
- Every new model or endpoint ships with tests; CI enforces backend coverage ≥ 70%.
- New API endpoints appear automatically in `/api/schema/` — frontend and mobile
  build against this schema.

## REST API Conventions (WBS-1.6)

### Endpoints and Data Format

- REST API endpoints use the `/api/` prefix.
- Resource endpoints use trailing slashes.
- Resource IDs are integers.
- JSON field names use snake_case.
- Timestamps use ISO 8601 with timezone information.
- Durations and playback positions are expressed in seconds.
- List endpoints use DRF page-number pagination unless documented otherwise.
- The default page size is 20.
- Paginated responses contain `count`, `next`, `previous`, and `results`.

### Authentication

- Web clients use Django session authentication and CSRF protection.
- Mobile clients use JWT Bearer authentication.

### Error Responses

HTTP 4xx and 5xx API responses use the following format:

```json
{
  "error": {
    "code": "room_private",
    "message": "This room requires an invitation."
  }
}
```

The HTTP status code and relevant response headers are preserved.

Clients should use `error.code` for programmatic decisions and
`error.message` for user-facing feedback.

Common error codes include:

| Code | Meaning |
|---|---|
| validation_error | Invalid request data |
| not_authenticated | Authentication required |
| permission_denied | Insufficient permissions |
| not_found | Resource not found |
| room_private | Private room requires an invitation |
| room_full | Room capacity reached |
| throttled | Request rate limit exceeded |
| server_error | Internal server error |

Module-specific error codes are preserved.

Validation messages include the affected field names.
Internal server errors do not expose exception details.

### Account deletion (WBS-4.5, FR-63)

`DELETE /api/auth/me/` with `{"password": "..."}` deletes the signed-in account (204).
A wrong password returns 400 (`error.fields.password`); admin accounts cannot delete
themselves (403).

- **Deleted:** follows, likes, saved albums and playlists, own playlists, hosted rooms and
  their chat, own chat messages, room memberships and join requests. For a musician also
  their songs and albums, which removes those songs from other users' playlists and history.
- **Kept, without the user:** listening events (play counts and trends stay correct) and
  copyright reports the user filed (open complaints are still reviewed).
- **Files** (avatar, a musician's audio and covers) are deleted from storage after the
  database change is committed; the user's JWT refresh tokens are blacklisted.

New models that point to `User` must choose `CASCADE` (personal data) or `SET_NULL` (data
others rely on) with this rule in mind. Details: `apps/accounts/deletion.py`.

### Client Integration

The shared web API client exposes the HTTP status, stable error code,
message and original response details through `ApiError`.

Mobile REST services should consume the same error envelope and map
backend error codes to their domain-specific error types.

### Scope

The convention applies to errors generated by the Django HTTP API.
WebSocket messages, HTTP redirects, admin pages and infrastructure-level
gateway failures are handled separately.
