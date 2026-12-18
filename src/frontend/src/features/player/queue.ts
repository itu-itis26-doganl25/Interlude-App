// Owner: B (Lara Doğan). Playback queue (WBS-8.2, WBS-8.4).

import type { PlaylistItem } from '../playlists/api';
import type { PlaybackQueue, PlayerTrack } from './types';

export function createQueue(
  tracks: readonly PlayerTrack[],
  startIndex = 0,
): PlaybackQueue {
  if (tracks.length === 0) {
    return { tracks: [], index: -1 };
  }

  const index = Number.isInteger(startIndex)
    ? Math.min(Math.max(startIndex, 0), tracks.length - 1)
    : 0;

  return { tracks: tracks.map((track) => ({ ...track })), index };
}

export function currentTrack(
  queue: PlaybackQueue,
): PlayerTrack | null {
  return queue.tracks[queue.index] ?? null;
}

/** With `wrap` (repeat all), stepping past either end goes round to the other. */
export function moveQueue(
  queue: PlaybackQueue,
  direction: -1 | 1,
  wrap = false,
): PlaybackQueue {
  const count = queue.tracks.length;
  let index = queue.index + direction;

  if (wrap && count > 1) index = (index + count) % count;

  if (index < 0 || index >= count) {
    return queue;
  }

  return { ...queue, index };
}

export function appendTracks(
  queue: PlaybackQueue,
  tracks: readonly PlayerTrack[],
): PlaybackQueue {
  if (tracks.length === 0) return queue;
  if (queue.tracks.length === 0) return createQueue(tracks);

  return {
    ...queue,
    tracks: [...queue.tracks, ...tracks.map((track) => ({ ...track }))],
  };
}

export function removeTrack(
  queue: PlaybackQueue,
  index: number,
): PlaybackQueue {
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= queue.tracks.length ||
    index === queue.index
  ) {
    return queue;
  }

  return {
    tracks: queue.tracks.filter((_, i) => i !== index),
    index: index < queue.index
      ? queue.index - 1
      : queue.index,
  };
}

export function playlistToTracks(
  items: readonly PlaylistItem[],
): PlayerTrack[] {
  return [...items]
    .sort((a, b) => a.position - b.position)
    .flatMap((item) =>
      item.is_playable && item.song
        ? [item.song]
        : [],
    );
}

/**
 * Shuffle: the current song moves to the front and everything else is dealt in a
 * random order after it. Song objects are moved, not copied, so the one playing
 * keeps playing.
 */
export function shuffleQueue(
  queue: PlaybackQueue,
  random: () => number = Math.random,
): PlaybackQueue {
  const current = currentTrack(queue);
  if (!current || queue.tracks.length < 2) return queue;

  const rest = queue.tracks.filter((_, i) => i !== queue.index);
  for (let i = rest.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [rest[i], rest[j]] = [rest[j], rest[i]];
  }
  return { tracks: [current, ...rest], index: 0 };
}

/**
 * Shuffle off: back to the order the songs came in. Songs removed while shuffled
 * stay removed, songs added while shuffled go at the end.
 */
export function unshuffleQueue(
  queue: PlaybackQueue,
  original: readonly PlayerTrack[],
): PlaybackQueue {
  const current = currentTrack(queue);
  if (!current) return queue;

  const present = new Set(queue.tracks);
  const known = new Set(original);
  const tracks = [
    ...original.filter((track) => present.has(track)),
    ...queue.tracks.filter((track) => !known.has(track)),
  ];
  return { tracks, index: tracks.indexOf(current) };
}
