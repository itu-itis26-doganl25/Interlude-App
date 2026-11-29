import type { QueueItem, RepeatMode } from '@/providers/PlayerProvider';
import type { Song } from '@/types/models';

/** What the player saves on the device, so it can come back after the app was closed. */
export const PLAYER_STORAGE_KEY = 'interlude.player';

export interface PlayerSnapshot {
  version: 1;
  userId: string;
  items: { songId: string; source: QueueItem['source'] }[];
  /** The unshuffled order, so shuffle can still be undone. */
  originalOrder: string[];
  currentSongId: string;
  positionMs: number;
  shuffle: boolean;
  repeat: RepeatMode;
  autoplay: boolean;
  /** A listen that has started and has not been reported yet. */
  openListen: { startedAt: string } | null;
}

export interface RestoredPlayer {
  queue: QueueItem[];
  original: QueueItem[];
  currentIndex: number;
  positionMs: number;
  openListen: { songId: string; startedAt: string } | null;
}

/** null for anything this version cannot read. */
export function parseSnapshot(raw: string | null): PlayerSnapshot | null {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    const valid =
      value?.version === 1 &&
      typeof value.userId === 'string' &&
      Array.isArray(value.items) &&
      value.items.every(
        (item: any) =>
          typeof item?.songId === 'string' &&
          (item.source === 'user' || item.source === 'recommended'),
      ) &&
      Array.isArray(value.originalOrder) &&
      typeof value.currentSongId === 'string' &&
      typeof value.positionMs === 'number' &&
      typeof value.shuffle === 'boolean' &&
      ['off', 'all', 'one'].includes(value.repeat) &&
      typeof value.autoplay === 'boolean' &&
      (value.openListen === null || typeof value.openListen?.startedAt === 'string');
    return valid ? (value as PlayerSnapshot) : null;
  } catch {
    return null;
  }
}

/** Joins the saved ids with the songs that still exist; null when none is left. */
export function rebuildPlayer(snapshot: PlayerSnapshot, songs: Song[]): RestoredPlayer | null {
  const byId = new Map(songs.map((song) => [song.id, song]));
  const queue: QueueItem[] = [];
  const savedCurrent = snapshot.items.findIndex((item) => item.songId === snapshot.currentSongId);
  let currentIndex = -1;
  let currentSurvived = false;

  snapshot.items.forEach(({ songId, source }, i) => {
    const song = byId.get(songId);
    if (!song) return;
    // The saved current song, or else the first one left after it.
    if (currentIndex < 0 && i >= savedCurrent) {
      currentIndex = queue.length;
      currentSurvived = i === savedCurrent;
    }
    queue.push({ song, source });
  });

  if (queue.length === 0) return null;
  if (currentIndex < 0) currentIndex = 0;

  // Shuffle undo compares objects, so `original` must hold the same ones as `queue`.
  const unused = [...queue];
  const original: QueueItem[] = [];
  for (const id of snapshot.originalOrder) {
    const at = unused.findIndex((item) => item.song.id === id);
    if (at >= 0) original.push(...unused.splice(at, 1));
  }

  const current = queue[currentIndex].song;
  return {
    queue,
    original: [...original, ...unused],
    currentIndex,
    positionMs: currentSurvived
      ? Math.min(Math.max(snapshot.positionMs, 0), current.durationMs)
      : 0,
    openListen:
      currentSurvived && snapshot.openListen
        ? { songId: current.id, startedAt: snapshot.openListen.startedAt }
        : null,
  };
}
