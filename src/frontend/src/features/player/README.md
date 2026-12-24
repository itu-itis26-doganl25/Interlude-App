# Music Player — WBS-8.2

Owner: B (Lara Doğan)  
Design lead: A (Şevval Tüfekçi)

## Architecture

PlayerProvider is mounted inside the authenticated AppLayout.
Playback state is shared across application routes and reset on user changes.

## Features

- Play, pause, seek, volume and mute.
- Previous and next track navigation.
- Ordered playback queue with duplicate entries.
- Queue removal without interrupting the current track.
- Automatic advancement when a track finishes.
- Playlist-to-player integration.
- Catalogue and track detail playback controls.
- Album playback and queue integration.
- Reusable add-to-playlist actions.
- Bounded automatic stream recovery and manual retry.
- Listening analytics: play, skip and complete.
- Per-user persistent playback state and explicit resume.

## Catalogue and Playlist Integration

TrackActions is integrated into catalogue song rows, search results using SongRow, and track detail pages.

Album playback preserves track order and excludes unpublished songs. Empty albums and albums containing only drafts have disabled playback controls.

Playlist playback preserves order and duplicate entries while skipping unavailable songs.

PublicPlaylists is integrated into public profile pages.

## Streaming Contract

Backend dependency: WBS-8.1 (#54).

- `GET /api/catalogue/songs/{id}/stream/`
- `POST /api/stream-urls/`

The streaming adapter validates stream URLs and expiration timestamps.

Single-stream requests are used for individual playback and stream renewal.

Batch streaming is used for saved queue restoration, with a maximum of 50 unique song IDs per request. Larger queues are split into multiple requests.

Signed streaming URLs and storage credentials are not persisted locally.

## Playback Recovery

Recoverable media errors trigger one automatic stream renewal per queue entry. Playback position and pause state are preserved.

Saved playback state uses the existing WBS-12.3 storage helpers. Resume is explicitly initiated by the user.

Queue restoration uses the batch streaming API, preserving duplicate entries and original order while skipping unavailable songs.

Restoration requests support cancellation.

## Analytics and Logout

Listening events are buffered per user.

Normal unmount cancels active uploads while preserving pending events for subsequent sessions.

Explicit logout cancels active analytics uploads and clears the current user's pending analytics storage before the logout request.

Saved playback recovery state remains user-specific and is preserved.

## Tests

Run from `src/frontend`:

```bash
npm run typecheck
npm run lint
npm run build
npm test
npm test -- --coverage
npm audit
```

Integration tests cover catalogue playback, track detail actions, album playback, playlist selection, queue restoration, cancellation and logout cleanup.

## Validation Results

- Test files: 24 passed.
- Tests: 297 passed.
- Statement coverage: 87.46%.
- Branch coverage: 79.97%.
- Function coverage: 88.32%.
- Line coverage: 91.05%.
- Production build: passed.
- Dependency audit: 0 vulnerabilities.

## Remaining Validation

- Coordinate final player design with the design lead.
- Validate responsive layouts in a real browser.
- Validate real Azure audio playback, seeking and URL recovery.
- Perform staging regression under WBS-15.3 (#73).

Room WebRTC audio is separate from individual music playback.

Shuffle deals only the songs after the current one. While it is on, each step to the next song adds
one more song from the list being played at the end of the queue (`pickRefill` in `queue.ts`), so the
queue does not run dry; turning it off puts what is next back in order and takes those songs out again.

Recommendation-based autoplay is not implemented in this iteration.