# Rooms

Owner: D (Kağan Temur). Listening rooms: the REST API (WBS-9.1), access and
capacity (WBS-9.3), the room WebSocket for presence (WBS-10.1) and chat
(WBS-10.2). Song requests (WBS-9.6) and moderation (WBS-10.5) will use the
same socket. Room **audio** is not here: it
comes from the Go media server (`src/server`, ADR 0001).
Requirements: FR-26–FR-29, FR-49–FR-51, FR-57, FR-65, NFR-13. Full REST schema: `/api/docs/` (tag `rooms`).

## REST endpoints

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/rooms/?search=<text>` | Active **public** rooms, newest first (paginated); `search` matches part of the name, ignoring case |
| POST | `/api/rooms/` | Create a room `{"name", "description"?, "is_private"?, "auto_approve"?}`; you become host and first participant |
| GET | `/api/rooms/<id>/` | The room page: room plus participants in join order. Private rooms: participants, or `?invite=<token>` |
| POST | `/api/rooms/<id>/join/` | Join `{"invite"?}` (joining a room you are in is harmless) |
| DELETE | `/api/rooms/<id>/join/` | Withdraw your pending join request |
| POST | `/api/rooms/<id>/leave/` | Leave; the host role passes to the earliest joiner, the last one out closes the room |
| GET | `/api/rooms/<id>/messages/?before=<id>` | Older chat messages, newest first, 50 per page (participants only) |
| POST | `/api/rooms/<id>/media-token/` | A fresh token for the media server (participants only) |

All need a logged-in user. Create and join also return `media`
(`{url, token, expires_at}`, or `null` without a media server) for room audio.

Every room has `description`, `is_private`, `auto_approve`, `capacity` (10)
and `invite_token`, which is only filled in for the host of a private room.
`description` is optional: up to 200 characters, trimmed, `""` when not given
(blank or `null` also become `""`). It is set when the room is created and
cannot be changed afterwards. The socket snapshot carries it too.

### Access and capacity (WBS-9.3)

- **Public rooms** (default) are listed and anyone can join. `auto_approve` has no effect.
- **Private rooms** never appear in the list or in search, not even for their
  host. The invite token is the only way in; there is no password, and friends
  need the invite like everyone else. Share it as a link to the room page, e.g.
  `/rooms/<id>?invite=<token>`; the page loads the room with `?invite=` and
  joins with `{"invite": token}`.
- **Join approval:** in a private room with `auto_approve: false`, a join with
  the right invite creates a join request instead. The host approves or declines
  it on the room WebSocket (below).
- **Capacity:** at most 10 people, host included. Pending requests do not take a
  place; approving one checks the limit again.

Join responses:

| Status | Body | When |
|---|---|---|
| 200 | room page with `media` | You are in (or were already) |
| 202 | `{"status": "pending", "request_id"}` | Waiting for the host. Asking again returns the same request. Open the room socket to wait. |
| 404 `room_private` | | Private room without the invite or with a wrong one (looks the same as a missing room) |
| 404 | | No such room, or it has closed |
| 409 `room_full` | | 10 people already in the room |

Error codes are on `detail` for now (`response.data["detail"].code` in DRF);
WBS-1.6 will return them as `{"error": {"code", "message"}}`.

## Room WebSocket

```
ws(s)://<host>/ws/rooms/<id>/              web: session cookie
ws(s)://<host>/ws/rooms/<id>/?token=<jwt>  mobile: JWT access token
```

**Join over REST first, then open the socket.** The socket lets in current
participants, and people whose join request is pending (they wait on it);
capacity and private rooms are checked by the REST join.

- Web: the session cookie logs you in. The page's origin must be in `ALLOWED_HOSTS`,
  so other sites cannot open a socket with your cookie.
- Mobile: a WebSocket cannot send an `Authorization` header, so pass the same
  access token in `?token=`. When it expires (15 min), refresh it and reconnect
  with the new one; an open socket stays open.

A refused socket is accepted and then closed at once with one of these codes:

| Close code | Meaning | What the client should do |
|---|---|---|
| 4401 | Not logged in, or the token is invalid or expired | Refresh the token, reconnect |
| 4403 | Not a participant (or you left the room, maybe on another device), or your join request was declined or withdrawn | Join over REST, or leave the room page |
| 4404 | No such room, or the room has closed | Leave the room page |

Any other close (network drop, 1006) means reconnect with backoff.

### Messages

Every message, both ways, is a JSON object `{"type": "...", "payload": {...}}`.

**Client → server**

| type | payload | Effect |
|---|---|---|
| `ping` | `{}` | Answered with `pong`. Send every **25 s**: it keeps proxies (Azure) from closing an idle socket. |
| `room.leave` | `{}` | Same as the REST leave; your socket is then closed with 4403. |
| `join_request.approve` | `{request_id}` | Host only: let the person in (fails with `room_full` if there is no place) |
| `join_request.decline` | `{request_id}` | Host only: turn the request down |
| `chat.send` | `{text, client_id?, reply_to?}` | Post to the room chat (participants only); see [Chat](#chat-wbs-102) |
| `chat.whisper` | `{to, text, client_id?, reply_to?}` | A private message to participant `to` (user id); see [Whispers](#whispers-wbs-105-fr-61) |
| `participant.kick` | `{user_id}` | Host only: remove someone; they may join again. See [Kick and ban](#kick-and-ban-wbs-105-fr-62) |
| `participant.ban` | `{user_id}` | Host only: remove someone for good (this room only) |
| `song_request.create` | `{song_id}` | Participants: request a published song; see [Song requests](#song-requests-wbs-96-fr-58) |
| `song_request.approve` | `{request_id}` | Host and co-hosts: add the requested song to the room queue |
| `song_request.reject` | `{request_id}` | Host and co-hosts: turn the request down |
| `playback.next` | `{after?}` | Host and co-hosts: start the first song in the queue. Apps send `after` (the id of the song that ended) when a song ends; see [Song requests](#song-requests-wbs-96-fr-58) |
| `queue.add` | `{song_id}` | Host and co-hosts: add a published song to the end of the queue, without a request |
| `queue.move` | `{item_id, to}` | Host and co-hosts: move a queued song to index `to` (0 = plays next) |
| `queue.remove` | `{item_id}` | Host and co-hosts: take a song out of the queue |
| `participant.cohost` | `{user_id, cohost}` | Host only: make a participant a co-host (`cohost: true`) or take it back. See [Co-hosts](#co-hosts) |

**Server → client**

| type | payload | When |
|---|---|---|
| `room.snapshot` | the room page (as `GET /api/rooms/<id>/`), each participant with `online`, the last 50 chat messages as `recent_messages` (oldest first); the room queue as `queue`; every pending song request as `pending_song_requests` (oldest first, even if older than the recent chat); for the host also `pending_requests` (join requests) | First message on every connect and reconnect, and again for a participant who just became host. Replace your whole room state with it. |
| `participant.joined` | `{user, joined_at, online: false}` | Someone joined over REST (they are not connected yet) |
| `participant.online` | `{user}` | Someone's first socket opened |
| `participant.offline` | `{user}` | Someone's last socket closed (they may come back, see below) |
| `participant.left` | `{user, reason?}` | Someone left: explicitly, or by not coming back in time. `reason` is `kicked` or `banned` only when the host removed them |
| `room.removed` | `{banned}` | The host kicked or banned you; the socket then closes with 4403 |
| `host.changed` | `{host}` | Follows `participant.left` when the host left |
| `participant.cohost` | `{user, is_cohost}` | The host made someone a co-host, or took it back |
| `room.closed` | `{}` | The last participant left; the socket then closes with 4404 |
| `chat.message` | `{message}` | A new chat message, yours included (whispers: only their two parties) |
| `pong` | `{}` | Reply to `ping` |
| `join_request.created` | `{request: {id, user, created_at}}` | Host only: someone is waiting |
| `join_request.resolved` | `{request_id, outcome}` | Host only: drop it from the list. `outcome` is `approved`, `declined` or `cancelled` |
| `playback.changed` | `{song, playing}` | The host loaded a song, or played or paused it (see Playback) |
| `song_request.updated` | `{message}` | The host approved or rejected a song request; `message.request_status` is `queued` or `rejected` |
| `queue.changed` | `{queue}` | The room queue changed; replace your whole queue with it |
| `error` | `{code, message, action?}` | Your message was not understood (`bad_message`, `unknown_type`) or refused (`not_host`, `not_found`, `room_full`, `message_invalid`, `slow_down`, `not_a_participant`, and the playback codes below); the socket stays open. When available, `action` identifies the client message type. |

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

### Waiting for approval (WBS-9.3)

After a `202` from the join, open the room socket as usual. Instead of the
snapshot you get:

| type | payload | Then |
|---|---|---|
| `join_request.pending` | `{request_id}` | Show the waiting screen. You hear nothing else from the room. |
| `join_request.approved` | `{request_id}` | Followed by `room.snapshot` on the same socket: you are in |
| `join_request.declined` | `{request_id}` | The socket closes with 4403 (4404 if the room closed meanwhile) |

Withdrawing the request (`DELETE .../join/`) closes the waiting socket with
4403. A waiting person is not a participant: they are not shown online and the
grace period does not apply. If the host leaves, the new host gets the pending
requests in their fresh snapshot; if the room closes, every waiting person is declined.

### Online, offline and leaving (NFR-13)

- A participant is **online** while they have at least one socket open (web and
  phone count as one person).
- When their last socket drops they are **offline** but still a participant.
  If they reconnect within `ROOM_RECONNECT_GRACE_SECONDS` (default 30) nothing
  else happens; the snapshot brings them up to date.
- If they do not, they **leave** exactly as with the REST leave: the host role
  passes to the earliest joiner and the last one out closes the room.

### Playback (WBS-11.2, FR-32–FR-34)

The host and co-hosts (see [Co-hosts](#co-hosts)) control the room's audio on
this socket. Django checks that the sender is the current host or a co-host
(FR-34) and that the song can be played, then sends
the command to the Go media server (`src/server`), which streams the audio to
every listener over WebRTC.

| Client sends | Payload | Effect |
|---|---|---|
| `playback.load` | `{song_id}` | Make this the room's song and start it from the beginning |
| `playback.play` | `{}` | Resume where it was paused |
| `playback.pause` | `{}` | Pause for everyone |
| `playback.seek` | `{position}` | Jump to `position` seconds |

Load, play and pause are announced to everyone as
`playback.changed {"song": {"id", "title", "duration_seconds"} | null, "playing"}`,
and the snapshot has the same object as `playback`. **Seek is not announced
here**, and neither is the position: both travel on the media server's data
channel, which every listener already receives (ADR 0001).

| Error code | When |
|---|---|
| `not_host` | Someone other than the current host sent a playback command |
| `song_unavailable` | The song doesn't exist, isn't published, or has no audio |
| `nothing_loaded` | Play, pause or seek before a song was loaded |
| `message_invalid` | Seek position is not a number from 0 to the song's length |
| `media_unavailable` | The media server is not configured, not reachable, or refused the command |

If the media server fails, nothing changes in the room and only the host gets
the error. When the host leaves, the new host takes over the controls; when
the room closes, its song is cleared.

**Django → media server.** `media.send_control` posts the command to
`{MEDIA_SERVER_INTERNAL_URL or MEDIA_SERVER_URL}/rooms/{id}/control` with a
30-second token whose `role` is `control` (listeners' tokens have no role, so
the media server refuses them on this route). Load, play and seek include a
fresh stream URL (WBS-8.1), because stream URLs expire. With local file storage
the URL is built from `BACKEND_BASE_URL`, which must be reachable from the
media server.

| Setting | Default | |
|---|---|---|
| `MEDIA_SERVER_INTERNAL_URL` | empty | Private address of the media server for these calls (e.g. inside Azure); falls back to `MEDIA_SERVER_URL` |
| `MEDIA_CONTROL_TIMEOUT_SECONDS` | `3` | How long to wait for the media server |
| `BACKEND_BASE_URL` | `http://localhost:8000` | Where the media server downloads locally stored audio |

Moving on to the next song: every app of the host and co-hosts sends
`playback.next {after: <song id>}` when the current song ends (and "Play next" sends
`playback.next {}`); Django loads the first song in the queue, once (see below).


**When the media server restarts.** It keeps each room's song in memory only, so
after a restart it answers `play` and `seek` with 409 "nothing loaded". Django
remembers where the song was (`Room.position_seconds`, plus `playing_since`
while it plays), so instead of failing it loads the song again at that place
and carries on: a paused song resumes where it was paused, a playing one about
where it had got to, and a song that had already finished starts over. If the
song can no longer be played (unpublished, or its audio is gone), Django drops
it: everyone gets `playback.changed {song: null, playing: false}` and the host
gets `error {code: "song_unavailable"}` so they can choose another.

### Chat (WBS-10.2)

A message (in `chat.message`, `recent_messages` and the history endpoint):

```json
{"id": 41, "kind": "text", "author": {"id": 9, "username": "mert"},
 "recipient": null, "text": "this song!", "song": null, "request_status": null,
 "created_at": "2026-12-13T18:04:11Z", "client_id": "c-17"}
```

- **Kinds:** `text` (people), `system` (the server: "mert joined the room",
  "ayse left the room", "mert is now the host"; `author` is `null`) and
  `request` (song requests, WBS-9.6: `song` and `request_status` filled in) and
  `whisper` (WBS-10.5: `recipient` filled in; `null` for every other kind).
- **Sending:** `chat.send` with `text` (trimmed; 1–500 characters, otherwise
  `error message_invalid`). Everyone in the room, you included, gets
  `chat.message`. Pass a `client_id` (any string up to 64 characters) to show
  the message straight away and replace it when yours comes back: only the
  socket that sent it gets `client_id` back.
- **Replies:** pass `reply_to` (a message id) to answer an earlier message.
  Every chat message has `reply_to`: null, or `{id, kind, author, text, song}`
  of the message it answers (null again if that message was deleted). Text and
  song-request messages can be quoted by anyone; a whisper only in a whisper
  between the same two people, so a reply never shows a private line to
  anyone else. Anything else (system lines, another room, unknown ids) gets
  `error message_invalid` "You can't reply to that message."
- **Flood limit:** more than `ROOM_CHAT_MAX_MESSAGES` (5) in
  `ROOM_CHAT_WINDOW_SECONDS` (5) from one socket gets `error slow_down`; the
  message is not posted.
- **History:** every snapshot carries the last 50 messages, so a reconnect fills
  any gap. For older ones, `GET /api/rooms/<id>/messages/` returns
  `{"results": [...newest first], "next_before": 123}`; pass
  `?before=<next_before>` for the next page until it is `null`. Participants of
  open rooms only (404 otherwise); a bad `before` is a 400.
- People waiting for approval see no chat and cannot post (`not_a_participant`).
- Messages are kept when the room closes and deleted with their author's account
  (WBS-4.5). System messages are plain text, so they keep the username they were
  written with.

### Whispers (WBS-10.5, FR-61)

- `chat.whisper {to, text, client_id}`: a private message to another
  participant. Same text rules and flood limit as `chat.send` (whispers count
  towards it).
- Stored as a chat message with `kind: "whisper"`, the sender as `author` and
  `recipient`. Only the author's and the recipient's sockets (all their
  devices) get it as `chat.message`; the sender's socket gets its `client_id`.
- Nobody else ever sees it (NFR-14): `recent_messages` in the snapshot and the
  history endpoint leave out whispers between other people.
- Errors: `not_found` (`to` is not a user id, or that person is not in the
  room), `message_invalid` (bad text, or a whisper to yourself), `slow_down`.

### Co-hosts

- A room has one host and any number of co-hosts. Participants in the snapshot
  carry `is_cohost`; people who join start as `false`.
- The host sends `participant.cohost {user_id, cohost: true|false}`. Everyone gets
  `participant.cohost {user, is_cohost}` and a system message ("mert is now a
  co-host"). Sending what is already true changes nothing.
- Co-hosts control the music like the host: the `playback.*` commands, `queue.add`,
  `queue.move`, `queue.remove` and approving or rejecting song requests. Kick, ban, join requests,
  the invite link and choosing co-hosts stay with the host.
- When the host leaves, the co-host who joined earliest becomes host (and stops
  being a co-host); with no co-hosts, the earliest participant does, as before.
  A co-host who leaves or is removed is not a co-host when they come back.
- Errors: `not_host`, `not_found` (that person is not in the room, or the room
  closed), `message_invalid` (`cohost` is not true or false, or the host named
  themselves).

### Kick and ban (WBS-10.5, FR-62)

- The host sends `participant.kick {user_id}` or `participant.ban {user_id}`.
  The person leaves the room (`services.remove_participant`), and a system
  message says "mert was removed by the host" or "mert was banned by the host".
- Their sockets get `room.removed {"banned": false|true}` and close with 4403.
  Everyone else gets `participant.left {user, reason: "kicked"|"banned"}`.
- They lose the room audio too: Django sends `{"action": "remove", "user": "<id>"}`
  to the media server, which closes their WebRTC connections and refuses media
  tokens issued to them before that moment. They cannot get a new one
  (`/media-token/` is for participants). The command is sent from a background
  thread and retried with back-off (`MEDIA_REMOVE_RETRY_SECONDS`, 1/2/4/8 s), so
  the host is never held up; if every try fails the user is still out of the
  room and an error is logged.
- A kicked user may join again. A banned one is stored in `RoomBan` and every
  join is refused with **403 `room_banned`**, even with the invite and even in
  rooms where the host approves joiners (no join request is made). The ban is
  for that room only and stays when the host changes. There is no unban yet.
- Errors: `not_host`, `not_found` (not in the room, or `user_id` is not a user
  id), `message_invalid` (the host cannot remove themselves; they leave instead).

### Song requests (WBS-9.6, FR-58)

Owner: C (Sudenaz). Rules in `song_requests.py`; tests in `test_song_requests.py` and
`test_song_requests_socket.py`.

- A participant requests a **published** catalogue song with `song_request.create`. The
  request is a chat message with `kind: "request"`, the song and `request_status: "pending"`,
  so everyone gets it as `chat.message` and it appears in `recent_messages`.
- The host answers with `song_request.approve` or `song_request.reject`. Everyone gets
  `song_request.updated` with the same message and its new `request_status`: `queued` or
  `rejected`. A request is answered only once.
- Approving adds the song to the end of the room queue. Everyone gets `queue.changed` with
  the whole queue, and `room.snapshot` includes it as `queue`:

```json
{"queue": [{"id": 4, "song": {"id": 12, "title": "Night Shift"},
            "requested_by": {"id": 9, "username": "mert"}, "added_at": "2026-12-16T18:00:00Z"}]}
```

- The host does not request songs: `queue.add {song_id}` puts one straight at the end of the
  queue (`requested_by` is the host). Everyone gets `queue.changed`. Errors: `not_host`,
  `song_unavailable` (not found or not published), `not_found` (room closed).
- The host reorders the queue with `queue.move {item_id, to}`: `item_id` is the queue item's
  `id`, `to` its new index in the queue as everyone sees it (0 plays next; past the end means
  last). Everyone gets `queue.changed`. Errors: `not_host`, `not_found` (no such item, or the
  room closed), `message_invalid` (`to` is not a whole number).
- The host or a co-host takes a song out with `queue.remove {item_id}`; the rest keep their
  order and everyone gets `queue.changed`. A song from an approved request stays "queued" in
  the request history. Errors: `not_host`, `not_found` (no such item, or the room closed).

- A user has at most one pending request per song, enforced by a database constraint
  (`rooms_one_pending_request`), so simultaneous requests cannot slip through. Requests
  count towards the chat flood limit (`slow_down`).
- `room.snapshot` lists every pending song request as `pending_song_requests`, so the host
  can still answer requests that are older than the 50 messages in `recent_messages`.
- A queued song that is unpublished later (a copyright takedown, or its musician turning it
  back into a draft) is left out of the queue, and `playback.next` removes it for good, even
  when no playable song is left.

| Error | When |
|---|---|
| `song_unavailable` | The song does not exist or is not published (also when approving, if it was unpublished meanwhile) |
| `already_requested` | You already have a pending request for this song |
| `already_decided` | The request was already approved or rejected |
| `not_host` | Someone other than the host tried to answer |
| `not_found` | No such request in this room |

**Playing the next song:** `playback.next` (host and co-hosts) takes the first song off the
queue and loads it like `playback.load`, so everyone gets `playback.changed` and
`queue.changed`. With an empty queue it fails with `queue_empty`; if the media server fails,
the song stays in the queue.

- **"Play next" button:** send `playback.next {}`. It always moves on.
- **A song ended:** send `playback.next {after: <id of the song that ended>}`. Every client
  of the host and co-hosts (web, phone, several tabs) sends this when it sees the end, and
  Django moves on **once**: later messages are ignored without an error, because the room's
  song is no longer `after`, or (the same song queued twice in a row) it started again less
  than 10 seconds ago. An empty queue is not an error here either. `after` that is not a
  whole number fails with `message_invalid`.
- If no host or co-host has the room open when a song ends, the room stops until one of
  them plays the next song.

## How it fits together

| File | Role |
|---|---|
| `services.py` | Join, leave, capacity, join-request and chat rules (membership changes lock the room row). After the change commits, they announce it to the room (`transaction.on_commit`), so REST and socket clients get the same events. |
| `realtime.py` | Room group name, message envelope, the events services send |
| `consumers.py` | `RoomConsumer`: access check, snapshot, presence, ping, grace period, playback commands |
| `playback.py` | Host-only load / play / pause / seek; sends them to the media server (WBS-11.2) |
| `media.py` | Media tokens for listeners, and `send_control` for playback commands |

| `consumers.py` | `RoomConsumer`: access check, snapshot, presence, ping, grace period, chat and its flood limit |
| `auth.py` | Session cookie (with origin check) or `?token=` JWT |
| `routing.py`, `config/asgi.py` | `ws/rooms/<id>/` → `RoomConsumer` |
| `models.py` | `Room` (with access settings), `RoomParticipant`, `JoinRequest`, `ChatMessage`, and `RoomConnection` (one row per open socket, used for `online`) |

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

`tests/backend/rooms/`: `test_room_api.py`, `test_services.py`, `test_song_requests.py`,
`test_media_token.py`, `test_access.py` (WBS-9.3 over REST),
`test_description.py` (room description), and the WebSocket tests
`test_presence.py`, `test_join_requests.py`, `test_chat.py`, `test_whispers.py`,
`test_moderation.py` (kick and ban) and
`test_playback.py`,  `test_song_requests_socket.py` (through the full ASGI app, with the media server replaced
by a recorder); `test_media_control.py` tests the real HTTP call against a
local server. The race for the last place in `test_access.py` needs PostgreSQL
(`DATABASE_URL`) and is skipped on SQLite. From `src/backend`, run plain `pytest` (it reads `pytest.ini`), or only
the room tests with:

```bash
pytest -k rooms
```

## Invite Token Regeneration (WBS-9.5, FR-57)

POST /api/rooms/{id}/invite-token/

Regenerates the invitation token of an active private room.
Only the current host can perform this action.

Response:
{"invite_token": "<new-token>"}

- 200: Token regenerated successfully.
- 403 (not_host): User is not the current host.
- 404: Room unavailable or inaccessible.
- 409 (room_not_private): Public room.

The previous token becomes invalid for new joins.
Existing participants and pending join requests are preserved.
Room capacity and approval requirements remain enforced.

Token regeneration uses a database transaction and room-level
locking to remain consistent with membership operations.
No database migration is required.
