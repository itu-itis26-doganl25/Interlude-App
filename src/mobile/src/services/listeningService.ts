import type { Song } from '@/types/models';
import { songs } from './musicService';

export interface ListeningReport {
  /** Added by the outbox. A retry carries the same id, so the server can ignore repeats. */
  eventId?: string;
  songId: string;
  /** null when the user listens alone (not inside a Listening Room). */
  roomId: string | null;
  /** ISO timestamp of when this listen started. */
  startedAt: string;
  durationListenedMs: number;
  skipped: boolean;
  /** Set on the event sent when a listen begins. */
  started?: boolean;
}

export type ListeningStart = Pick<ListeningReport, 'songId' | 'roomId' | 'startedAt'>;

export interface HistoryEntry {
  id: string;
  song: Song;
  roomId: string | null;
  /** For a server that says it was in a room but not in which. */
  inRoom?: boolean;
  startedAt: string;
  durationListenedMs: number;
  skipped: boolean;
}

export interface HistoryPage {
  /** Newest first. */
  items: HistoryEntry[];
  /** Pass it back to get the next page; null on the last one. */
  nextCursor: string | null;
}

export interface ListeningService {
  report(event: ListeningReport): Promise<void>;
  /** Puts the song in the history as soon as it starts. */
  reportStart(start: ListeningStart): Promise<void>;
  /** Only counted plays; the server does the filtering. */
  getHistory(cursor?: string): Promise<HistoryPage>;
}

// ---------- Mock implementation ----------

const PAGE_SIZE = 20;
/** A listen counts as a play from this length, or when the song played to its end. */
const PLAY_THRESHOLD_MS = 30_000;

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const isPlay = (listen: ListeningReport) =>
  !listen.skipped || listen.durationListenedMs >= PLAY_THRESHOLD_MS;

function toEntry(listen: ListeningReport, id: string): HistoryEntry | null {
  const song = songs.find((s) => s.id === listen.songId);
  if (!song) return null;
  const { roomId, startedAt, durationListenedMs, skipped } = listen;
  return { id, song, roomId, startedAt, durationListenedMs, skipped };
}

const MINUTE = 60_000;
const DAY_MINUTES = 24 * 60;

/** Sample listens: [minutes ago, song index, room id]. */
const samples: [number, number, string | null][] = [
  [5, 0, null],
  [9, 0, null],
  [13, 0, null],
  [30, 1, null],
  [45, 2, 'r1'],
  [DAY_MINUTES + 20, 3, null],
  [DAY_MINUTES + 25, 4, 'r2'],
  [DAY_MINUTES + 31, 4, 'r2'],
  ...Array.from({ length: 22 }, (_, i): [number, number, string | null] => [
    DAY_MINUTES * (3 + Math.floor(i / 5)) + i * 7,
    i % 5,
    null,
  ]),
];

const seededAt = Date.now();

const seeded: ListeningReport[] = samples.map(([minutesAgo, songIndex, roomId]) => ({
  songId: songs[songIndex].id,
  roomId,
  startedAt: new Date(seededAt - minutesAgo * MINUTE).toISOString(),
  durationListenedMs: songs[songIndex].durationMs,
  skipped: false,
}));

let reported: ListeningReport[] = [];

type Position = Pick<HistoryEntry, 'startedAt' | 'id'>;

/** Newest first; the id breaks ties so that the cursor is stable. */
const newestFirst = (a: Position, b: Position) =>
  b.startedAt.localeCompare(a.startedAt) || b.id.localeCompare(a.id);

export const mockListeningService: ListeningService & {
  getReportedEvents(): ListeningReport[];
  clearReportedEvents(): void;
} = {
  async report(event) {
    await wait(100);
    reported = [...reported, event];
  },

  async reportStart() {
    // The mock history is built from the finished listens.
  },

  async getHistory(cursor) {
    await wait(300);
    const all = [
      ...seeded.map((listen, i) => ({ listen, id: `h${i}` })),
      ...reported.map((listen, i) => ({ listen, id: `e${i}` })),
    ]
      .filter(({ listen }) => isPlay(listen))
      .map(({ listen, id }) => toEntry(listen, id))
      .filter((entry): entry is HistoryEntry => entry !== null)
      .sort(newestFirst);

    // The cursor points at the last entry sent, so new listens cannot shift the pages.
    let remaining = all;
    if (cursor) {
      const [startedAt, id] = cursor.split('|');
      remaining = all.filter((entry) => newestFirst({ startedAt, id }, entry) < 0);
    }
    const items = remaining.slice(0, PAGE_SIZE);
    const last = items[items.length - 1];
    return {
      items,
      nextCursor: remaining.length > PAGE_SIZE ? `${last.startedAt}|${last.id}` : null,
    };
  },

  getReportedEvents: () => [...reported],
  clearReportedEvents: () => {
    reported = [];
  },
};
