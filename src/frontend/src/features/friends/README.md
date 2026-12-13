# Friends listening now (WBS-10.3, FR-59)

Owner: D (Kağan Temur).

`/friends` (sidebar: **Friends**) shows what the people you follow are
playing right now.

- Data: `GET /api/me/friends/?page=N`. Each person has `now_playing`:
  `null`, or `{song, room}` where `room` is `null` (listening alone),
  `{visibility: "private"}` or `{visibility: "public", id, name}`. The
  backend only fills it in for friends (mutual follows) who have
  "show what I'm listening to" on (`/api/me/privacy/`); see
  `src/backend/apps/profiles/live_status.py`.
- Friends with `now_playing: null` are left out. Public rooms get a **Join**
  button that opens the room page; private rooms are never named.
- The list refreshes every 30 seconds and with the round Refresh button,
  keeping every page loaded with **Show more**.

## Files

- `FriendsListeningPage.tsx`: the page.
- `api.ts`: `friendsApi.list(page)` and the `NowPlaying` type.
- `routes.tsx`, `friends.css`.

## Tests

`src/frontend/tests/friends/FriendsListening.test.tsx`. Run with `npm test`
in `src/frontend`.
