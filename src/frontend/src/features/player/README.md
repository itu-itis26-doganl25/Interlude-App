# Music Player — WBS-8.2

Owner: B (Lara Doğan)
Design lead: A (Şevval Tüfekçi)

## Architecture

PlayerProvider is mounted inside the authenticated AppLayout.
Playback state is shared across application routes and reset on
user changes.

## Features

- Play, pause, seek, volume and mute.
- Previous and next track navigation.
- Ordered playback queue with duplicate entries.
- Queue removal without interrupting the current track.
- Automatic advancement when a track finishes.
- Playlist-to-player integration.
- Add-to-playlist action in the player.
- Bounded automatic stream recovery and manual retry.
- Listening analytics: play, skip and complete.
- Per-user persistent playback state and explicit resume.

## Catalogue Integration

Import TrackActions into catalogue song cards or track lists:

    import { TrackActions } from '../player/TrackActions';

    <TrackActions track={song} />

PlayerTrack requires an integer id, title, artist and duration_seconds.
The cover field is optional.

For album or playlist playback, use usePlayer().playTracks()
with an ordered array of PlayerTrack objects.

## Streaming Contract

Planned dependency: WBS-8.1 (#54).

GET /api/catalogue/songs/{id}/stream/

The streaming adapter expects a time-limited URL
(url or stream_url) and expires_at.

The final response schema must be confirmed with the backend owner.

Streaming URLs and storage credentials are not persisted locally.

## Recovery

Recoverable media errors trigger one automatic stream renewal
per queue entry. Playback position and pause state are preserved.

Saved playback state uses the existing WBS-12.3 storage helpers.
Resume is explicitly initiated by the user.

Queue restoration temporarily uses catalogue song detail requests
with bounded concurrency. Duplicate entries and original order
are preserved. Missing songs are omitted.

## Tests

    npx vitest run tests/player/
    npx vitest run tests/playlists/PlaylistIntegration.test.tsx
    npx vitest run --coverage

## Remaining Integration

- Confirm final WBS-8.1 streaming response contract.
- Replace temporary detail lookup with batch song lookup.
- Integrate TrackActions into actual catalogue pages.
- Integrate PublicPlaylists into public profile pages.
- Connect analytics cleanup to verified authentication/logout.
- Coordinate final player design with the design lead.
- Validate real Azure audio playback, seeking and URL recovery.
- Perform staging regression under WBS-15.3 (#73).

Room WebRTC audio is separate from individual music playback.
Shuffle, repeat and recommendation-based autoplay are not
implemented in this iteration.
