# Playlists

Owner: E (Efe Arda Demir). Playlist API (WBS-8.3). Requirements: FR-47, FR-48,
UC-18. Consumed by the playlist UI and player queue (WBS-8.4) and profile pages
(WBS-4.2). Full schema: `/api/docs/` (tag `playlists`).

## Endpoints

| Method | Path | Who | Purpose |
|---|---|---|---|
| GET | `/api/playlists/` | logged in | Own playlists (paginated: 20 per page, `?page_size=` up to 100) |
| POST | `/api/playlists/` | logged in | Create `{"name", "is_public"?, "is_displayed"?}` |
| GET | `/api/playlists/{id}/` | owner; any logged-in user if public | Playlist with its items in order |
| PATCH | `/api/playlists/{id}/` | owner | Rename and/or change `is_public` ("Public") and `is_displayed` ("Show on my profile") |
| DELETE | `/api/playlists/{id}/` | owner | Delete the playlist |
| POST | `/api/playlists/{id}/items/` | owner | Append `{"song": <id>}`; 409 `song_already_in_playlist` when it is already there |
| POST | `/api/playlists/{id}/albums/` | owner | Append a whole album `{"album": <id>}` in track order; songs already in the playlist are skipped. Answers `{"added": [items], "skipped": n}` (201, or 200 when nothing was new) |
| DELETE | `/api/playlists/{id}/items/{item_id}/` | owner | Remove one item |
| GET | `/api/playlists/users/{user_id}/` | logged in | A user's displayed playlists (profile, FR-48) |

## Rules

- **Visibility** has three states:

  | State | `is_public` | `is_displayed` | Who can open it |
  |---|---|---|---|
  | Private (default for new playlists) | false | false | Only the owner; `404` for everyone else, so its existence is not shown |
  | Public | true | false | Any logged-in user, e.g. from a link; they can save it to their library |
  | Public, on profile | true | true | Same, and it is listed on the owner's profile (FR-48) |

  Showing a private playlist on the profile is `400` (`is_displayed`: "Make the
  playlist public before showing it on your profile."). Setting `is_public: false`
  also sets `is_displayed: false`. Changing someone else's playlist returns `404`.
- `name` must not be blank (`400`, UC-18 E1). `PUT` is not supported; use `PATCH`.
- Only songs the user can play may be added (published, or the musician's own draft —
  the catalogue visibility rule). A song is added only once: `items/` answers
  `409` when it is already there, and adding an album skips such songs. Duplicates from
  before this rule are kept.
- Each item's `song` has `is_liked`: whether the viewer likes it (for the heart).
- Items keep the order they were added in (`position` ascending; removing an item
  leaves a gap, which does not change the order).
- **Playing a playlist:** queue `items` in order and skip items with
  `"is_playable": false` — the song was unpublished after it was added (UC-18 E2).
  For those items `song` is `null`, so draft details are not exposed. Songs deleted
  from the catalogue disappear from playlists.

```json
GET /api/playlists/7/
{
  "id": 7, "name": "Road trip", "is_public": true, "is_displayed": true,
  "owner": {"id": 3, "username": "elif"}, "item_count": 2,
  "created_at": "...", "updated_at": "...",
  "items": [
    {"id": 11, "position": 0, "is_playable": true, "added_at": "...",
     "song": {"id": 4, "title": "Intro", "artist": {"id": 2, "username": "mert"}, "duration_seconds": 180}},
    {"id": 12, "position": 1, "is_playable": false, "song": null, "added_at": "..."}
  ]
}
```

## Errors

Every non-2xx response uses the shared format from WBS-1.6 (`config/exceptions.py`,
see the backend README): `{"error": {"code": "...", "message": "..."}}`.

| Status | `error.code` | When (this app) |
|---|---|---|
| 400 | `validation_error` | Blank `name`, showing a private playlist on the profile, or adding a song the user cannot play; the message names the field |
| 401 | `not_authenticated` | Not logged in (every endpoint) |
| 404 | `not_found` | Unknown playlist, someone else's private playlist, or changing someone else's playlist |
| 405 | `method_not_allowed` | `PUT` (use `PATCH`) |

## Tests

Tests live in `tests/backend/playlists/`. From `src/backend`:

```bash
pytest ../../tests/backend/playlists -c pytest.ini --rootdir .
```
