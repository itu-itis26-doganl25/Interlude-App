# Moderation — copyright reports and takedowns (WBS-3.3)

Owner: C (Sudenaz). Requirements: FR-11, FR-52, UC-22.

## Endpoints

| Method | Path | Who | What |
|---|---|---|---|
| POST | `/api/reports/` | signed-in users | Report a published song: `{"song": <id>, "description": "..."}` |
| GET | `/api/reports/?status=open` | admins | Reports, newest first, paginated; `status` is `open`, `removed` or `rejected` |
| GET | `/api/reports/<id>/` | admins | One report |
| POST | `/api/reports/<id>/reject/` | admins | No violation: the report is closed, nothing else changes |
| POST | `/api/reports/<id>/remove/` | admins | Take the content down (see below) |

Rules for reporting: the description is required, only published songs can be reported,
musicians cannot report their own songs, and a user has at most one open report per song.
If the reporter deletes their account, the report stays (its reporter becomes empty) so the
complaint is still reviewed.

Handling a report that is no longer open returns **409** with the code
`report_already_handled` (for example when two admins act at the same time).

## What a takedown does

In one database transaction:

1. **All of the uploader's songs are unpublished.** Search, profiles, playlists, discovery
   and streaming already hide unpublished songs (`Song.objects.visible_to` / `is_published`),
   so nothing else needs to change. The `Song` model itself is not modified.
2. **The uploader is deactivated** and `User.copyright_banned_at` is set. The account can
   never be reactivated: the admin user API refuses it, Django admin shows `is_active` as
   read-only, and a database constraint (`accounts_user_banned_is_inactive`) forbids a
   banned account from being active.
3. **Rooms playing one of the uploader's songs** stop playing it (`current_song` is cleared).
4. **Every open report on the uploader's songs** is closed as `removed`.

## Known limits

- A stream URL handed out **before** the takedown keeps working until it expires
  (`MEDIA_URL_EXPIRY_SECONDS`); new requests are refused immediately.
- Open room WebSocket connections are not notified; clients see the change the next time
  they load the room.