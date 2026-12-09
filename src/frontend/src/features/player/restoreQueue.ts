// Owner: B (Lara Doğan). Playback restoration (WBS-8.2 / WBS-12.3).

import { api, ApiError } from '../../lib/api/client';
import type { SavedPlayerState } from '../../lib/analytics/playbackRecovery';
import type { PlayerTrack } from './types';

import {
  getBatchStreamAccess,
  MAX_BATCH_SONGS,
} from './streaming';

export interface RestoredQueue {
  tracks: PlayerTrack[];
  index: number;
  position: number;
}

export type SongLookup = (
  id: number,
  signal?: AbortSignal,
) => Promise<PlayerTrack | null>;

export const lookupSong: SongLookup = async (id, signal) => {
  try {
    const song = await api.get<PlayerTrack>(
      `catalogue/songs/${id}/`,
      { signal },
    );

    if (
      !song ||
      song.id !== id ||
      typeof song.title !== 'string' ||
      !Number.isSafeInteger(song.artist?.id) ||
      typeof song.artist?.username !== 'string' ||
      (
        song.duration_seconds !== null &&
        (
          !Number.isFinite(song.duration_seconds) ||
          song.duration_seconds < 0
        )
      )
    ) {
      throw new Error('Invalid song metadata.');
    }

    return song;
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) {
      return null;
    }

    throw error;
  }
};

export async function restoreQueue(
  saved: SavedPlayerState,
  lookup?: SongLookup,
  signal?: AbortSignal,
): Promise<RestoredQueue | null> {
  if (
    !Number.isInteger(saved.queue_index) ||
    saved.queue_index < 0 ||
    saved.queue_index >= saved.queue.length ||
    saved.queue[saved.queue_index] !== saved.song
  ) {
    return null;
  }

  const ids = [...new Set(saved.queue)];
  const songs = new Map<number, PlayerTrack>();

  if (lookup) {
    // Custom lookup for tests and explicit callers.
    for (let i = 0; i < ids.length; i += 8) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const results = await Promise.all(
        ids.slice(i, i + 8).map((id) => lookup(id, signal)),
      );

      for (const song of results) {
        if (song) songs.set(song.id, song);
      }
    }
  } else {
    // WBS-8.1: resolve saved queues through the batch API.
    for (let i = 0; i < ids.length; i += MAX_BATCH_SONGS) {
      if (signal?.aborted) {
        throw new DOMException('Aborted', 'AbortError');
      }

      const batch = await getBatchStreamAccess(
        ids.slice(i, i + MAX_BATCH_SONGS),
        signal,
      );

      for (const item of batch.results) {
        songs.set(item.song.id, item.song);
      }
    }
  }

  if (signal?.aborted) {
    throw new DOMException('Aborted', 'AbortError');
  }

  const entries = saved.queue.flatMap((id, originalIndex) => {
    const song = songs.get(id);

    return song ? [{ song, originalIndex }] : [];
  });

  if (!entries.length) return null;

  const sameIndex = entries.findIndex(
    (entry) => entry.originalIndex === saved.queue_index,
  );

  const nextIndex = entries.findIndex(
    (entry) => entry.originalIndex > saved.queue_index,
  );

  const index = sameIndex >= 0
    ? sameIndex
    : nextIndex >= 0
      ? nextIndex
      : 0;

  const rawPosition =
    sameIndex >= 0 && Number.isFinite(saved.position_seconds)
      ? Math.max(0, saved.position_seconds)
      : 0;

  const position = Math.min(
    rawPosition,
    entries[index].song.duration_seconds ?? rawPosition,
  );

  return {
    tracks: entries.map((entry) => entry.song),
    index,
    position,
  };
}
