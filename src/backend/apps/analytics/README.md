# Analytics

Owner: E (Efe Arda Demir). Records listening events from the players (WBS-12.1),
serves aggregated statistics for the musician dashboard and Studio (WBS-12.2), discovery
lists and the browse feed (WBS-7.3), up-next recommendations (WBS-7.6) and the web helpers for the offline
event buffer and playback recovery (WBS-12.3).
Requirements: FR-22, FR-35–FR-39, FR-53, FR-55, FR-56, UC-15, UC-16, NFR-06, NFR-14. Full schema: `/api/docs/` (tag `analytics`).

## Endpoints

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/api/analytics/events/` | any logged-in user | Record a play / skip / complete event |
| GET | `/api/analytics/dashboard/` | musician | Statistics for the requester's own tracks |
| GET | `/api/analytics/songs/<song_id>/` | musician (track owner) | Statistics for one own track |
| GET | `/api/analytics/studio/` | musician | Studio figures for own tracks, with the previous period |
| GET | `/api/analytics/my-stats/` | any logged-in user | Own plays, listening time and top 5 songs, artists, albums and genres |
| GET | `/api/analytics/recently-played/` | any logged-in user | Own last 10 distinct songs |
| GET | `/api/analytics/trending/` | any logged-in user | Top 10 songs of the last 7 days |
| GET | `/api/analytics/history/` | any logged-in user | Own listens, newest first (cursor) |
| GET | `/api/analytics/browse/` | any logged-in user | Live public rooms, trending and new releases in one response |
| GET | `/api/analytics/up-next/` | any logged-in user | Up to 10 songs to play after a seed song |

### Recording an event (players: web, room, mobile)

```json
POST /api/analytics/events/
{
  "client_event_id": "6f1c0f3e-0d7a-4b8e-9a51-3f2a9c1d7e10",
  "song": 12,
  "event_type": "play",          // "play" | "skip" | "complete"
  "position_seconds": 0,         // optional, playback position
  "room": 3                      // optional; omit/null for individual playback
}
```

- Send one event when playback **starts** (`play`), when the user **skips** (`skip`)
  and when a track **finishes** (`complete`). **Every listen must end with `skip` or
  `complete`**: send `skip` with the current `position_seconds` whenever the listener
  leaves a track before its end (next/previous, picking another song, stopping) —
  otherwise the listen is never counted as a play (see below).
- Generate a new `client_event_id` (`crypto.randomUUID()`) **per playback action**
  and reuse it when retrying. A retried event returns `200` with the stored event
  instead of creating a duplicate (UC-15 A1); a new event returns `201`.
- `song` must be playable by the user (published, or the musician's own draft — the
  same rule as the catalogue). `room` may be any existing room, closed ones included,
  because events can arrive late; it only sets the `context`.
- `400` for unknown/unplayable songs, unknown rooms, unknown event types or a
  position beyond the track duration. `401` when not logged in. `429` above
  120 events/minute per user.
- The response includes `context` (`"individual"` or `"room"`) and never the user.

### Statistics (musician dashboard)

Query params (all optional): `start`, `end` (inclusive `YYYY-MM-DD`, in
`Europe/Istanbul`; default: last 30 days ending today), `interval`
(`day` | `week` | `month`, default `day`). The range is limited to 366 days.

```json
GET /api/analytics/dashboard/?start=2026-11-01&end=2026-11-07
{
  "range": {"start": "2026-11-01", "end": "2026-11-07", "interval": "day", "tz": "Europe/Istanbul"},
  "total_plays": 4,
  "total_likes": 3,
  "tracks": [
    {"song_id": 1, "title": "Alpha", "plays": 3, "skips": 2, "completions": 2, "likes": 2},
    {"song_id": 2, "title": "Beta",  "plays": 1, "skips": 2, "completions": 0, "likes": 1}
  ],
  "top_tracks": [ /* top 5 of `tracks` with plays > 0 */ ],
  "plays_over_time": [{"period": "2026-11-01", "plays": 0}, ...]
}
```

- **Play rule (FR-36, Project Plan v4):** a play counts only once a listen completes or
  reaches 30 s — a `complete` event, or a `skip` event with `position_seconds >= 30`.
  `play` events only mark starts and are not counted. `skips` and `completions` are
  raw event counts.
- `plays` counts plays under that rule. `tracks` lists every own track (drafts and
  zero-play tracks included), most played first. `plays_over_time` has one entry per
  period with empty periods as `0`; `period` is the first day of the day / week
  (Monday) / month, in local time.
- **Likes (FR-37, WBS-5.2):** `likes` per track and `total_likes` count the likes given
  in the range that still stand; a removed like, or a like of a deleted account, no
  longer counts. Likers are never shown.
- `songs/<id>/` returns `range`, `track` (one `tracks` entry) and `plays_over_time`.
- `401` when not logged in; listeners and other musicians' published tracks get
  `403`; unknown tracks and other musicians' drafts `404` (existence is not revealed). Responses contain only aggregates — no listener identifiers (NFR-14).

### Studio figures (WBS-12.2, mobile Studio screen and web dashboard)

Query param: `range` = `7d` | `30d` | `90d` (default `30d`; the ranges of the mobile
Studio contract). The range is rolling and ends today (`Europe/Istanbul`); every
figure also has `previous`, the same figure for the period of the same length just
before.

```json
GET /api/analytics/studio/?range=7d
{
  "range": {"name": "7d", "start": "2026-11-30", "end": "2026-12-06",
            "previous_start": "2026-11-23", "previous_end": "2026-11-29", "tz": "Europe/Istanbul"},
  "plays":             {"value": 2,    "previous": 1},
  "unique_listeners":  {"value": 2,    "previous": 1},
  "listening_seconds": {"value": 250,  "previous": 200},
  "completion_rate":   {"value": 25.0, "previous": 100.0},
  "skip_rate":         {"value": 50.0, "previous": 0.0},
  "room_plays":        {"value": 1,    "previous": 0},
  "solo_plays":        {"value": 1,    "previous": 1},
  "likes":             {"value": 3,    "previous": 1},
  "new_followers":     {"value": 2,    "previous": 1}
}
```

Definitions (Efe, 6 Dec 2026), all over the requester's own tracks:
- `plays`: the play rule above; `room_plays` / `solo_plays` split them by whether the
  listen happened in a room.
- `unique_listeners`: distinct listeners with a counted play. Listens of deleted
  accounts still count as plays, not as listeners.
- `completion_rate` / `skip_rate`: `complete` / `skip` events per listen started
  (`play` event), in percent with one decimal, at most 100; `null` when no listen
  started.
- `listening_seconds`: the track length for each `complete` (the reached position if
  the length is unknown) plus the reached position for each `skip`. Seeking moves the
  position, so this is an estimate.
- `likes`: likes given to the tracks in the period that still stand, as on the
  dashboard (the mobile contract's `totalLikes`).
- `new_followers` (Efe, 16 Dec 2026): follows of the musician given in the period that
  still stand, from active accounts, as in the profile's follower count (WBS-4.3). An
  unfollow deletes the follow, so it also lowers past periods.
- Listener countries are not collected. Top songs and plays over time: `dashboard/`.
- `400` for an unknown `range`; `401` / `403` as for the dashboard.

### Discovery (WBS-7.3, FR-55, FR-56)

Song lists use one card shape (never the audio file; play through the streaming API):

```json
{"id": 12, "title": "Night Shift", "artist": {"id": 3, "username": "mert"},
 "album": 4, "album_title": "Night Shift EP", "genres": ["Indie"],
 "cover": "https://…", "duration_seconds": 214}
```

- `recently-played/` — the requester's **last 10 distinct** songs, last played first
  (any event marks a song as played). Songs no longer playable are left out. The
  service `discovery.recently_played(user)` is also meant for the listener profile
  (WBS-4.1).
- `trending/` — **top 10** published songs by plays in the **last 7 days** (rolling),
  using the play rule above; songs without a play are not listed. Ties: more likes
  first (the song's current like count, WBS-5.2, Project Plan v4), then the oldest
  song. Removed content (WBS-3.3) is excluded through `is_published`.
- `history/` — every listen of the requester (one entry per `play` start), newest
  first: `{"id", "played_at", "context", "song"}`. Cursor pagination, 20 per page:
  follow `next` / `previous`; there is no page number or total count.
- `browse/` — the browse feed in one response:
  `{"rooms": [...], "trending": [...], "new_songs": [...], "new_singles": [...], "new_albums": [...]}`, up to
  **10** items each (Efe's decision, 6 Dec; the plan and FR-22 leave the count open).
  `rooms`: open public rooms, newest first, in the room list shape
  (`GET /api/rooms/`, WBS-9.3) with `participant_count`; private rooms are never
  listed. `trending`: as `trending/`. `new_songs`: newest published songs (song card).
  `new_singles`: newest published standalone songs, independently limited to 10, with
  `created_at` so browsers can merge them with album releases without duplicates.
  `new_albums`: newest albums with at least one published song, in the album list
  shape (`GET /api/catalogue/albums/`). A bounded number of queries regardless of list size (NFR-06).
- All four: `401` when not logged in. Responses never contain listener identities;
  recently played and history only read the requester's own events.

### Up-next recommendations (WBS-7.6)

```
GET /api/analytics/up-next/?seed=12&exclude=14,15,21&limit=10
```

- `seed` (required): the song playing now; `404` if the user cannot play it.
  `exclude`: comma-separated ids already in the queue, at most **100** (Efe's
  decision, 6 Dec). `limit`: 1–10, default 10 (Project Plan v4: "up to 10").
- Returns up to `limit` published songs in the discovery card shape, best first:
  same artist and same genre, then same artist, then same genre (sharing at
  least one of the seed's genres; a seed without genres matches nothing), then any other song played in the
  last 7 days. Inside each group: more plays this week (play rule above) first, then
  the oldest song. The seed and excluded songs are never returned; unrelated songs
  nobody played this week are not recommended, so the list can be shorter than 10.
- A fixed rule, no model or training. Two queries whatever the catalogue size.
- `400` for a missing / non-numeric `seed`, a bad `limit`, or a bad or too long
  `exclude`; `401` when not logged in.

### Your stats (WBS-12.2, listener statistics)

Query params:

- `range` = `7d` | `30d` | `90d` (default `30d`), rolling and ending today
  (`Europe/Istanbul`), as for the Studio figures.
- `top` = `1`–`50` (default `5`): how many songs `top_songs` holds. The other lists
  always stay at 5. The profile's "On repeat" asks for 30.

```json
GET /api/analytics/my-stats/?range=7d
{
  "range": {"name": "7d", "start": "2026-12-10", "end": "2026-12-16", "tz": "Europe/Istanbul"},
  "plays": 42,
  "listening_seconds": 8100,
  "top_songs":   [{"song": { /* discovery song card */ }, "plays": 9}],
  "top_artists": [{"artist": {"id": 3, "username": "mert", "display_name": "Mert"},
                   "plays": 12}],
  "top_albums":  [{"album": {"id": 4, "title": "Night Shift EP",
                             "artist": {"id": 3, "username": "mert"}, "cover": null}, "plays": 7}],
  "top_genres":  [{"name": "Indie", "plays": 15}]
}
```

- Always the requester's own events; there is no parameter for another user.
- Plays and listening time are defined as above (play rule FR-36, `listening_seconds`).
  Listens in rooms and alone both count.
- Lists hold the **top 5** (Efe's decision, 16 Dec) unless `top` asks for more songs,
  most played first, then by name.
  Only items with a play are listed. A song with several genres counts for each of
  them; a song without an album or genre is missing from that list only.
- Top artists carry `display_name` (the username when it is unset), as user search
  does; songs and albums keep the catalogue's artist card (`id`, `username`).
- Songs the user can no longer open (unpublished, removed) are left out of every
  figure, as in the listening history.
- `400` for an unknown `range` or a `top` outside 1–50; `401` when not logged in.

### Offline event buffer and playback recovery (FR-53, WBS-12.3)

Recovery state is kept **on the device only** (Project Plan v4); there is no
recovery endpoint. The web helpers live in `src/frontend/src/lib/analytics/`
(the mobile app has its own equivalents):

- `eventQueue.ts` — `createEventQueue({ userId })`; `queue.start()` once after login,
  then `queue.track({ song, event_type, position_seconds?, room? })` on play / skip /
  complete. Events are stored in `localStorage` first and sent one by one, oldest
  first, to `POST events/`. On a network error, `401`, `429` or `5xx` they stay
  buffered and are retried on the browser `online` event, the next event or the next
  start; a `400` event is dropped (it can never succeed). The `client_event_id` makes
  retries safe (`200` with the stored event), so each event is stored once.
- `playbackRecovery.ts` — `saveResumePoint(userId, state)` with the current song,
  position, queue (song ids), queue index, shuffle, repeat and autoplay;
  `loadResumePoint(userId)` after an app start or reconnect to offer "Resume at
  mm:ss" (resolve the queue ids with the catalogue's batch song lookup, WBS-8.1, and
  skip ids that are no longer playable); `clearResumePoint(userId)` when the queue
  has finished.
- **Logout:** `await queue.flush()` while still logged in, then `stop()` and
  `clearAnalyticsStorage(userId)`. Local data is kept per user, so on a shared device
  one account's events or resume point are never sent or shown for another.

## Errors

Every non-2xx response uses the shared format from WBS-1.6 (`config/exceptions.py`,
see the backend README): `{"error": {"code": "...", "message": "..."}}`. Clients
decide on `error.code`; `error.message` is for people and may change.

| Status | `error.code` | When (this app) |
|---|---|---|
| 400 | `validation_error` | Bad event payload, bad `start` / `end` / `interval`, Studio `range` or up-next params; the message names the field (`position_seconds: …`) |
| 401 | `not_authenticated` | Not logged in (every endpoint) |
| 403 | `permission_denied` | Statistics or Studio figures for a listener, or another musician's published track |
| 404 | `not_found` | Unknown track or up-next seed, or another musician's draft |
| 429 | `throttled` | More events than the event throttle allows |

## Tests

Tests live in `tests/backend/analytics/`. From `src/backend`:

```bash
pytest ../../tests/backend/analytics -c pytest.ini --rootdir .
```
