# Rooms

Owner: D (Kağan Temur). Listening rooms: the REST API (WBS-9.1) and the room
WebSocket for presence (WBS-10.1). Chat (WBS-10.2), song requests (WBS-9.6) and
moderation (WBS-10.5) will use the same socket. Room **audio** is not here: it
comes from the Go media server (`src/server`, ADR 0001).
Requirements: FR-26–FR-29, NFR-13. Full REST schema: `/api/docs/` (tag `rooms`).

## REST endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/rooms/` | Active rooms, newest first (paginated) |
| POST | `/api/rooms/` | Create a room `{"name": ...}`; you become host and first participant |
| GET | `/api/rooms/<id>/` | The room page: room plus participants in join order |
| POST | `/api/rooms/<id>/join/` | Join (joining twice is harmless) |
| POST | `/api/rooms/<id>/leave/` | Leave; the host role passes to the earliest joiner, the last one out closes the room |
| POST | `/api/rooms/<id>/media-token/` | A fresh token for the media server (participants only) |

All need a logged-in user. Create and join also return `media`
(`{url, token, expires_at}`, or `null` without a media server) for room audio.

## Room WebSocket

```
ws(s)://<host>/ws/rooms/<id>/              web: session cookie
ws(s)://<host>/ws/rooms/<id>/?token=<jwt>  mobile: JWT access token
```

**Join over REST first, then open the socket.** The socket only lets in current
participants; capacity and private rooms are checked by the REST join.

- Web: the session cookie logs you in. The page's origin must be in `ALLOWED_HOSTS`,
  so other sites cannot open a socket with your cookie.
- Mobile: a WebSocket cannot send an `Authorization` header, so pass the same
  access token in `?token=`. When it expires (15 min), refresh it and reconnect
  with the new one; an open socket stays open.

A refused socket is accepted and then closed at once with one of these codes:

| Close code | Meaning | What the client should do |
|---|---|---|
| 4401 | Not logged in, or the token is invalid or expired | Refresh the token, reconnect |
| 4403 | Not a participant (or you left the room, maybe on another device) | Join over REST, or leave the room page |
| 4404 | No such room, or the room has closed | Leave the room page |

Any other close (network drop, 1006) means reconnect with backoff.

### Messages

Every message, both ways, is a JSON object `{"type": "...", "payload": {...}}`.

**Client → server**

| type | payload | Effect |
|---|---|---|
| `ping` | `{}` | Answered with `pong`. Send every **25 s**: it keeps proxies (Azure) from closing an idle socket. |
| `room.leave` | `{}` | Same as the REST leave; your socket is then closed with 4403. |

**Server → client**

| type | payload | When |
|---|---|---|
| `room.snapshot` | the room page (as `GET /api/rooms/<id>/`), each participant with `online` | First message on every connect and reconnect. Replace your whole room state with it. |
| `participant.joined` | `{user, joined_at, online: false}` | Someone joined over REST (they are not connected yet) |
| `participant.online` | `{user}` | Someone's first socket opened |
| `participant.offline` | `{user}` | Someone's last socket closed (they may come back, see below) |
| `participant.left` | `{user}` | Someone left: explicitly, or by not coming back in time |
| `host.changed` | `{host}` | Follows `participant.left` when the host left |
| `room.closed` | `{}` | The last participant left; the socket then closes with 4404 |
| `pong` | `{}` | Reply to `ping` |
| `error` | `{code, message}` | Your message was not understood (`bad_message`, `unknown_type`); the socket stays open |

`user` and `host` are `{"id": 7, "username": "ayse"}`. You do not get
`participant.online`/`offline` about yourself.

Example snapshot:

```json
{"type": "room.snapshot", "payload": {
  "id": 3, "name": "Friday Night",
  "host": {"id": 7, "username": "ayse"},
  "participant_count": 2, "current_song": null, "created_at": "2026-11-28T18:00:00Z",
  "participants": [
    {"user": {"id": 7, "username": "ayse"}, "joined_at": "2026-11-28T18:00:00Z", "online": true},
    {"user": {"id": 9, "username": "mert"}, "joined_at": "2026-11-28T18:02:10Z", "online": false}
  ]
}}
```

### Online, offline and leaving (NFR-13)

- A participant is **online** while they have at least one socket open (web and
  phone count as one person).
- When their last socket drops they are **offline** but still a participant.
  If they reconnect within `ROOM_RECONNECT_GRACE_SECONDS` (default 30) nothing
  else happens; the snapshot brings them up to date.
- If they do not, they **leave** exactly as with the REST leave: the host role
  passes to the earliest joiner and the last one out closes the room.

## How it fits together

| File | Role |
|---|---|
| `services.py` | Join and leave rules. After the change commits, they announce it to the room (`transaction.on_commit`), so REST and socket clients get the same events. |
| `realtime.py` | Room group name, message envelope, the events services send |
| `consumers.py` | `RoomConsumer`: access check, snapshot, presence, ping, grace period |
| `auth.py` | Session cookie (with origin check) or `?token=` JWT |
| `routing.py`, `config/asgi.py` | `ws/rooms/<id>/` → `RoomConsumer` |
| `models.py` | `RoomConnection`: one row per open socket, used for `online` |

## Running

`daphne` is first in `INSTALLED_APPS`, so `python manage.py runserver` serves
WebSockets too. In production run the ASGI app: `daphne config.asgi:application`.

- **One process** (one daphne serving HTTP and WebSockets): nothing to set; the
  in-memory channel layer is enough.
- **Several processes** (e.g. gunicorn for HTTP plus daphne, or several workers):
  set `REDIS_URL`, otherwise a REST leave handled by one process never reaches
  sockets held by another.

### Known limits

- If the server stops while sockets are open, their `RoomConnection` rows stay
  behind (those users look online) and any pending grace-period leave is lost.
  Leaving over REST still works. Clearing stale rows on start-up is a follow-up.
- No server-side idle timeout yet: a socket that dies without closing is noticed
  when the TCP connection times out.

## Tests

`tests/backend/rooms/`: `test_room_api.py`, `test_services.py`,
`test_media_token.py` and `test_presence.py` (WebSocket, through the full ASGI
app). From `src/backend`, run plain `pytest` (it reads `pytest.ini`), or only
the room tests with:

```bash
pytest -k rooms
```
