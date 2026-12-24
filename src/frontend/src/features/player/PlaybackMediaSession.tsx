import { useEffect, useRef } from 'react';
import { usePlayer } from './PlayerContext';
import { roomPlayback, useRoomPlayback, useRoomSession } from '../rooms/roomPlayback';
import { useRoomSongDetails } from '../rooms/useRoomSongDetails';

// Browsers implement different subsets of the Media Session API. A missing or
// rejected system control must never interrupt the in-app player.
function safely(update: () => void) {
  try { update(); } catch { /* Optional browser integration. */ }
}

function artworkFor(cover: string | null | undefined): MediaImage[] {
  if (!cover) return [];
  try {
    // System media controls need an absolute image URL, not a route-relative one.
    const src = new URL(cover, window.location.href);
    return src.protocol === 'https:' || src.protocol === 'http:' ? [{ src: src.href }] : [];
  } catch {
    return [];
  }
}

/** One owner of lock-screen, notification and hardware media controls per player. */
export function PlaybackMediaSession() {
  const player = usePlayer();
  const room = useRoomPlayback();
  const roomSession = useRoomSession();
  const mediaSession = typeof navigator !== 'undefined' ? navigator.mediaSession : undefined;
  const inRoom = Boolean(room || roomSession);
  const roomSong = room ? room.song : roomSession?.song;
  const roomDetails = useRoomSongDetails(mediaSession && inRoom ? roomSong?.id : undefined);
  const title = inRoom ? roomSong?.title : player.track?.title;
  const artist = inRoom ? roomDetails?.artist : player.track?.artist.username;
  const album = inRoom ? roomDetails?.album : undefined;
  const cover = inRoom ? roomDetails?.cover : player.track?.cover;
  const hasTrack = Boolean(title);
  const playing = inRoom ? room?.playing === true : player.status === 'playing';
  const latest = useRef(player);

  useEffect(() => { latest.current = player; }, [player]);

  // Safari/macOS can fall back to the page title and icon in its Now
  // Playing panel. Keep these in sync even if Media Session is unavailable.
  useEffect(() => {
    if (!title) return;
    const previous = document.title;
    const current = artist ? `${title} — ${artist}` : title;
    document.title = current;
    return () => { if (document.title === current) document.title = previous; };
  }, [title, artist]);

  useEffect(() => {
    if (!title) return;
    const src = artworkFor(cover)[0]?.src;
    if (!src) return;
    const icon = document.createElement('link');
    icon.rel = 'icon';
    icon.href = src;
    icon.dataset.playerArtwork = 'true';
    document.head.appendChild(icon);
    return () => icon.remove();
  }, [title, cover]);

  // Publish before loading, on actual playback, and when Safari reactivates
  // the document. Never republish on each timeupdate.
  useEffect(() => {
    if (!mediaSession || typeof MediaMetadata === 'undefined') return;
    const publish = () => safely(() => {
      mediaSession.metadata = title
        ? new MediaMetadata({ title, artist: artist ?? '', album: album ?? '', artwork: artworkFor(cover) })
        : null;
    });
    publish();
    window.addEventListener('pageshow', publish);
    window.addEventListener('focus', publish);
    document.addEventListener('visibilitychange', publish);
    return () => {
      window.removeEventListener('pageshow', publish);
      window.removeEventListener('focus', publish);
      document.removeEventListener('visibilitychange', publish);
    };
  }, [mediaSession, title, artist, album, cover, playing]);

  useEffect(() => {
    if (!mediaSession) return;
    safely(() => {
      mediaSession.playbackState = hasTrack ? (playing ? 'playing' : 'paused') : 'none';
    });
  }, [mediaSession, hasTrack, playing]);

  const { duration, position, status, queue, repeat } = player;
  const personal = hasTrack && !inRoom;
  const seekable = personal && Number.isFinite(duration) && duration > 0
    && status !== 'loading' && status !== 'error';
  const wraps = repeat === 'all' && queue.tracks.length > 1;
  const canGoBack = personal && (wraps || queue.index > 0);
  const canGoForward = personal && (wraps || queue.index < queue.tracks.length - 1);

  useEffect(() => {
    if (!mediaSession) return;
    safely(() => {
      if (!seekable || !Number.isFinite(position)) mediaSession.setPositionState();
      else mediaSession.setPositionState({
        duration, position: Math.max(0, Math.min(position, duration)), playbackRate: 1,
      });
    });
  }, [mediaSession, seekable, duration, position]);

  useEffect(() => {
    if (!mediaSession || !personal) return;
    // The personal queue is the only one this client can safely control.
    // Never send host commands or start personal playback from a room's
    // lock-screen controls, even during the transition into room mode.
    const actions: MediaSessionAction[] = [];
    function register(action: MediaSessionAction, handler: MediaSessionActionHandler) {
      safely(() => {
        mediaSession!.setActionHandler(action, (details) => {
          if (roomPlayback.getSession() || roomPlayback.get()) return;
          handler(details);
        });
        actions.push(action);
      });
    }
    register('play', () => latest.current.play());
    register('pause', () => latest.current.pause());
    if (canGoBack) register('previoustrack', () => latest.current.previous());
    if (canGoForward) register('nexttrack', () => latest.current.next());
    if (seekable) {
      register('seekto', ({ seekTime }) => {
        if (seekTime !== undefined && Number.isFinite(seekTime)) latest.current.seek(seekTime);
      });
      register('seekbackward', ({ seekOffset = 10 }) => latest.current.seek(latest.current.position - seekOffset));
      register('seekforward', ({ seekOffset = 10 }) => latest.current.seek(latest.current.position + seekOffset));
    }
    return () => actions.forEach((action) => safely(() => mediaSession.setActionHandler(action, null)));
  }, [mediaSession, personal, canGoBack, canGoForward, seekable]);

  useEffect(() => {
    if (!mediaSession) return;
    return () => {
      safely(() => { mediaSession.metadata = null; });
      safely(() => { mediaSession.playbackState = 'none'; });
      safely(() => mediaSession.setPositionState());
    };
  }, [mediaSession]);

  return null;
}
