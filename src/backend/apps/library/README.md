# Library API

Owner: Şevval. Everything a listener keeps, in one place: liked songs, saved
albums, followed artists, their own playlists and other people's playlists
they saved. Used by the mobile "Your Library" screen (WBS-14.3) and the web
library pages.

All endpoints need a logged-in user (401 otherwise). Each user only sees their
own library.

| Method | URL | What it does |
|---|---|---|
| GET | `/api/library/?limit=20` | Every section at once: the newest `limit` items (1–50, default 20) and the full `count` |
| GET | `/api/library/songs/` | Liked songs (paginated, `?page=` / `?page_size=`, `?ordering=`) |
| GET | `/api/library/albums/` | Saved albums (paginated, `?ordering=`) |
| GET | `/api/library/albums/<id>/` | `{"saved": bool, "can_save": bool}`: both false for unknown or hidden albums |
| POST | `/api/library/albums/<id>/` | Save an album: 201 when new, 200 when already saved |
| DELETE | `/api/library/albums/<id>/` | Unsave: always 200, also when it was never saved |
| GET | `/api/library/playlists/` | Saved playlists of other people (paginated, `?ordering=`) |
| GET | `/api/library/playlists/<id>/` | `{"saved": bool, "can_save": bool}`: both false for your own, unknown or hidden ones. Show a save button only when `can_save` is true |
| POST | `/api/library/playlists/<id>/` | Save someone else's playlist |
| DELETE | `/api/library/playlists/<id>/` | Unsave a playlist |
| GET | `/api/library/artist-playlists/` | Saved "All about \<artist\>" playlists (paginated, `?ordering=`) |
| GET, POST, DELETE | `/api/library/artist-playlists/<artist id>/` | The same three calls as for albums |

Save and unsave answer `{"saved": true}` or `{"saved": false}`.

`?ordering=` on the lists: `recent` (default; newest like or save first),
`title` (A to Z) or `artist` (artist A to Z, then title; for playlists the owner).
Anything else is 400.

Own playlists (`/api/playlists/`) and followed artists
(`/api/profiles/<my id>/following/`) have their own endpoints. Liked songs are also at
`/api/catalogue/songs/liked/` (same list, newest like first).

## Overview response

```json
{
  "liked_songs":      {"count": 12, "results": [/* songs, as /api/catalogue/songs/ */]},
  "saved_albums":     {"count": 3,  "results": [/* albums + "saved_at" */]},
  "followed_artists": {"count": 4,  "results": [/* person cards, as /following/ */]},
  "playlists":        {"count": 2,  "results": [/* own playlists, hidden ones included */]},
  "saved_playlists":  {"count": 1,  "results": [/* others' playlists + "saved_at" */]},
  "saved_artist_playlists": {"count": 1, "results": [/* {"id", "artist", "song_count", "saved_at"} */]}
}
```

`followed_artists` lists musicians only; listeners you follow are on your
profile's following list.

## Rules

- **Albums:** an album can be saved when it has at least one song you may
  see (the same rule as search). Unknown or draft-only albums are 404.
- **Playlists:** only someone else's public playlist (`is_public`) can be
  saved, whether or not it is shown on their profile. Private ones are 404, so
  their existence is not revealed. Your own playlists are already in your library: saving one is
  400.
- **"All about" playlists:** every musician with a published song has one. It is not stored
  as a playlist, so the save points at the artist and `id` is the artist's id. Without a
  published song, or for a deactivated account, it is 404.
- **When something becomes hidden** (an album's songs are unpublished, a
  playlist is made private, its owner is deactivated), it drops out of the library
  but the save is kept, so it comes back if it is shown again. It can still be
  unsaved with DELETE.
- Deleting an album or playlist deletes its saves.
