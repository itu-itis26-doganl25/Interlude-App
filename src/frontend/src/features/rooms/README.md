# Room UI

WBS-9.2 / 9.4 — listening rooms on the web. Room module lead: D (Kağan Temur);
room UI integration: B (Lara Doğan). Backend protocol:
[`src/backend/apps/rooms/README.md`](../../../../backend/apps/rooms/README.md).

## Routes

- `/rooms` — `RoomListPage`: search and browse public rooms; the round **+**
  ("New room") opens `CreateRoomDialog`.
- `/rooms/:roomId` — `RoomDetailPage`: join or leave, participants, join
  requests (host), invite link (`RoomInvitePanel`, private rooms). Live updates
  come from `useRoomSocket`.

## Create a room

`CreateRoomDialog` has the same frame and behaviour as "Create a playlist"
(`DialogShell` from `playlists/PlaylistDialogs.tsx`): Esc, × or Cancel close it
and focus returns to "New room"; on error the typed values stay. Options:
name, an optional **Description** (200 characters, with a counter; sent only
when filled in), **Private room**, and for private rooms **Auto-approve join
requests**. The description shows under the room title and on room cards.
On success it opens the new room.

## Chat (WBS-10.2)

`RoomChat` shows the room chat for participants, laid out like the mobile room
screen. `RoomDetailPage` owns the socket and the chat state:

- Messages come from the snapshot's `recent_messages` (last 50) and from
  `chat.message`. "Load earlier messages" calls
  `GET /api/rooms/{id}/messages/?before=<oldest id>`.
- Sending: `chat.send {text, client_id}`. The message shows greyed straight
  away and is swapped for the saved one when the server sends it back with the
  same `client_id` (inside the message). On `slow_down` or `message_invalid`
  the text goes back into the box with a notice.
- The host's join requests are cards in the chat (Approve / Decline), in time
  order with the messages.
- Song requests show their status in the chat; the host approves them in
  `SongRequestsPanel`.

## Whispers, kick and ban (WBS-10.5)

- Each participant row (except yours) has a "⋯" button that opens Whisper,
  and for the host Kick and Ban.
- Whisper sets who the next messages go to: a "Whispering to X" bar sits above
  the message box until you press × (or Escape), and messages are sent as
  `chat.whisper {to, text, client_id}`. Whispers are dashed, italic bubbles
  ("You whisper to X" / "X whispers to you", with Reply). If that person
  leaves, the bar turns into "X left the room" and nothing is sent (the draft
  stays) until you press × yourself, so a private draft never goes to everyone;
  if they come back you can whisper again. On `not_found` the text goes back
  into the box.
- Kick sends `participant.kick`; Ban asks first, then sends `participant.ban`.
  The list updates from `participant.left`.
- If you are removed, `room.removed` then close 4403 shows "The host removed
  you from this room." / "The host banned you from this room." A refused join
  (`room_banned`) shows "The host has banned you from this room."
- Tests: `tests/rooms/RoomModeration.test.tsx`.

## Buttons

Use the app's shared button styles, not page-specific ones:

| What | Class |
|---|---|
| Icon-only actions (Back, Refresh, Leave, New room) | `round-button` with `aria-label` and the same text in `data-tooltip`; `round-button-danger` for Leave, `round-button-primary` for New room |
| Main action (Join, Approve, Create) | `playlist-button playlist-button-primary` |
| Other actions (Cancel request, Try again) | `playlist-button` |
| Decline | `playlist-button playlist-danger` |
| Facts about the room ("You are the host", "Public room") | `room-label` (text, not a button) |

## Tests

`src/frontend/tests/rooms/`: `RoomIntegration.test.tsx` (list, detail, join,
leave, private rooms, approval), `RoomDialogs.test.tsx` (the pop-up and
buttons), `RoomChat.test.tsx` (chat) and `RoomDescription.test.tsx` (room
description). Run with `npm test` in `src/frontend`.

## Song Requests UI (WBS-9.7)

The SongRequestsPanel supports:

- Catalogue-backed song search and selection.
- Song request submission by room participants.
- Host-only approval and rejection.
- Real-time pending, queued and rejected statuses.
- Live room queue updates.
- Loading, empty, error and disconnected states.

### WebSocket integration

| Event | Purpose |
|---|---|
| `song_request.create` | Submit a song request |
| `song_request.approve` | Approve a pending request |
| `song_request.reject` | Reject a pending request |
| `chat.message` | Receive a new song request |
| `song_request.updated` | Update the request status |
| `queue.changed` | Update the room queue |
| `room.snapshot` | Restore room, queue and all `pending_song_requests`, including requests outside recent chat |

Submission and moderation actions wait for server confirmation.
Backend errors, connection failures and confirmation timeouts are handled.

### Testing

- `SongRequestsPanel.test.tsx`: UI behavior and interaction.
- `SongRequestsIntegration.test.tsx`: WebSocket integration, authorization
  controls, status updates, queue synchronization, errors and reconnection.

### Remaining validation

Manual end-to-end host and listener testing is required before closing WBS-9.7.

### Song request picker

The room shows a compact request summary and opens a responsive modal for catalogue
search, liked songs, owned playlists and saved playlists. Library sources are
paginated and unpublished/unplayable songs are not offered for requests.
Pending requests and decision history are displayed separately. Participants and
the room queue scroll independently without compressing the request controls.
