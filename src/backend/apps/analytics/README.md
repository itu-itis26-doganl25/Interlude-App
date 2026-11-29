# Analytics

Owner: E (Efe Arda Demir). Records listening events from the players (WBS-12.1),
serves aggregated statistics for the musician dashboard (WBS-12.2) and discovery
lists built from listening events (WBS-7.3).
Requirements: FR-35–FR-39, FR-55, FR-56, UC-15, UC-16, NFR-06, NFR-14. Full schema: `/api/docs/` (tag `analytics`).

## Endpoints

| Method | Path | Who | Purpose |
|---|---|---|---|
| POST | `/api/analytics/events/` | any logged-in user | Record a play / skip / complete event |
| GET | `/api/analytics/dashboard/` | musician | Statistics for the requester's own tracks |
| GET | `/api/analytics/songs/<song_id>/` | musician (track owner) | Statistics for one own track |
| GET | `/api/analytics/recently-played/` | any logged-in user | Own last 10 distinct songs |
| GET | `/api/analytics/trending/` | any logged-in user | Top 10 songs of the last 7 days |
| GET | `/api/analytics/history/` | any logged-in user | Own listens, newest first (cursor) |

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
  "tracks": [
    {"song_id": 1, "title": "Alpha", "plays": 3, "skips": 2, "completions": 2},
    {"song_id": 2, "title": "Beta",  "plays": 1, "skips": 2, "completions": 0}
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
- `songs/<id>/` returns `range`, `track` (one `tracks` entry) and `plays_over_time`.
- `401` when not logged in; listeners and other musicians' published tracks get
  `403`; unknown tracks and other musicians' drafts `404` (existence is not revealed). Responses contain only aggregates — no listener identifiers (NFR-14).

### Discovery (WBS-7.3, FR-55, FR-56)

Song lists use one card shape (never the audio file; play through the streaming API):

```json
{"id": 12, "title": "Night Shift", "artist": {"id": 3, "username": "mert"},
 "album": 4, "album_title": "Night Shift EP", "genre": "indie",
 "cover": "https://…", "duration_seconds": 214}
```

- `recently-played/` — the requester's **last 10 distinct** songs, last played first
  (any event marks a song as played). Songs no longer playable are left out. The
  service `discovery.recently_played(user)` is also meant for the listener profile
  (WBS-4.1).
- `trending/` — **top 10** published songs by plays in the **last 7 days** (rolling),
  using the play rule above; songs without a play are not listed. Ties: oldest song
  first for now — Project Plan v4 breaks ties by likes, added once the Like model
  (WBS-5.2) is merged. Removed content (WBS-3.3) is excluded through `is_published`.
- `history/` — every listen of the requester (one entry per `play` start), newest
  first: `{"id", "played_at", "context", "song"}`. Cursor pagination, 20 per page:
  follow `next` / `previous`; there is no page number or total count.
- All three: `401` when not logged in. Responses never contain listener identities;
  recently played and history only read the requester's own events.
- Not built yet: the browse feed (live public rooms + trending + new releases) waits
  for public/private rooms (WBS-9.3) and live room data (WBS-10.3).

## Tests

Tests live in `tests/backend/analytics/`. From `src/backend`:

```bash
pytest ../../tests/backend/analytics -c pytest.ini --rootdir .
```
