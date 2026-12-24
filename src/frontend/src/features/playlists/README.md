# Playlist UI

WBS-8.4 — FR-47, FR-48, UC-18

## Implemented Features

- Playlist listing and pagination
- Playlist creation, renaming and deletion
- Playlist details and ordered song display
- Song removal using playlist item IDs
- Reusable add-to-playlist component
- Profile visibility controls
- Public playlist listing component
- Owner-only management controls
- Loading, empty and error states

## Routes

- /playlists
- /playlists/:playlistId

## API Integration

Uses the shared frontend API client and the Playlist API
implemented under WBS-8.3 (#43).

## Integration with Other Modules

### Catalogue and Player

Import AddToPlaylist from this module and render:

<AddToPlaylist songId={song.id} />

### Public Profiles

Import PublicPlaylists and render:

<PublicPlaylists userId={user.id} />

### Player Queue

getPlayableSongIds(items) returns playable song IDs in
playlist order, preserving duplicates and skipping
unavailable tracks.

The player owner should use these IDs to initialize
the playback queue under WBS-8.2 (#69).

## Validation

- 15/15 playlist integration tests passed.
- 71/71 frontend tests passed.
- Playlist statement coverage: 93.23%.
- Overall frontend statement coverage: 91.79%.
- Production build passed.
- ESLint: 0 errors, 2 existing warnings.

## Pending Integration

- Connect playlist playback to the real player queue.
- Mount AddToPlaylist in catalogue and player views.
- Mount PublicPlaylists in public profile pages.
- Validate against the authenticated staging backend.
