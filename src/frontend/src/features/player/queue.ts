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

/** The queue with everything after the current song replaced by `next`. */
function withNext(queue: PlaybackQueue, next: readonly PlayerTrack[]): PlaybackQueue {
  return { ...queue, tracks: [...queue.tracks.slice(0, queue.index + 1), ...next] };
}

/**
 * Shuffle on: only the songs after the current one are dealt in a random order. The
 * songs already played and the one playing stay where they are, and no song is added.
 * Song objects are moved, not copied, so the one playing keeps playing.
 */
export function shuffleQueue(
  queue: PlaybackQueue,
  random: () => number = Math.random,
): PlaybackQueue {
  const next = queue.tracks.slice(queue.index + 1);
  if (!currentTrack(queue) || next.length < 2) return queue;

  for (let i = next.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [next[i], next[j]] = [next[j], next[i]];
  }
  return withNext(queue, next);
}

/**
 * A list started from its middle while shuffle is on: nothing before the chosen song
 * has been played, so those songs belong to "Next up" too, after the rest of the list.
 */
export function startFromCurrent(queue: PlaybackQueue): PlaybackQueue {
  if (queue.index <= 0) return queue;
  return {
    tracks: [...queue.tracks.slice(queue.index), ...queue.tracks.slice(0, queue.index)],
    index: 0,
  };
}

/**
 * Shuffle off: "Next up" goes back to the order the songs came in. `refills` are the
 * songs shuffle added by itself; the ones still waiting are taken out again. Songs you
 * queued while shuffled go at the end, and songs you removed stay removed.
 */
export function unshuffleQueue(
  queue: PlaybackQueue,
  original: readonly PlayerTrack[],
  refills: { has: (track: PlayerTrack) => boolean } = new Set<PlayerTrack>(),
): PlaybackQueue {
  if (!currentTrack(queue)) return queue;

  const next = queue.tracks.slice(queue.index + 1);
  const waiting = new Set(next);
  const known = new Set(original);
  return withNext(queue, [
    ...original.filter((track) => waiting.has(track)),
    ...next.filter((track) => !known.has(track) && !refills.has(track)),
  ]);
}

/**
 * The song shuffle adds at the end of the queue when it moves on, so the queue never
 * runs dry: a random one from `source` (the list being played) that is neither playing
 * nor already waiting. Songs not heard yet come first, and the song just played comes
 * back only when there is no other. Null when the list has nothing different to add.
 */
export function pickRefill(
  queue: PlaybackQueue,
  source: readonly PlayerTrack[],
  random: () => number = Math.random,
): PlayerTrack | null {
  // One song on its own is not a list to pick from.
  if (new Set(source.map((track) => track.id)).size < 2) return null;

  const ahead = new Set(queue.tracks.slice(queue.index).map((track) => track.id));
  const heard = new Set(queue.tracks.slice(0, queue.index).map((track) => track.id));
  const justPlayed = queue.tracks[queue.index - 1]?.id;

  const different = source.filter((track) => !ahead.has(track.id));
  const unheard = different.filter((track) => !heard.has(track.id));
  const notJustPlayed = different.filter((track) => track.id !== justPlayed);
  const choices = [unheard, notJustPlayed, different].find((list) => list.length > 0);
  if (!choices) return null;

  // A copy: the same song can be in the queue twice, and the player tells them apart.
  return { ...choices[Math.floor(random() * choices.length)] };
}
