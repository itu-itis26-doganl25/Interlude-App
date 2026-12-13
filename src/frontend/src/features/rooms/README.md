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
name, **Private room**, and for private rooms **Auto-approve join requests**.
On success it opens the new room.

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
leave, private rooms, approval) and `RoomDialogs.test.tsx` (the pop-up and
buttons). Run with `npm test` in `src/frontend`.
