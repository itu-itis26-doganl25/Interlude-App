import type { HistoryEntry } from '@/services';
import type { Song } from '@/types/models';

export interface HistoryRow {
  key: string;
  /** The latest listen of the row. */
  entry: HistoryEntry;
  /** How many listens in a row it stands for. */
  count: number;
}

export interface HistorySection {
  title: string;
  data: HistoryRow[];
}

/** Each song once, in the order it first appears. */
export function distinctSongs(songs: Song[]): Song[] {
  return [...new Map(songs.map((song) => [song.id, song])).values()];
}

/** 24-hour device time, e.g. "14:03". */
export function formatTimeOfDay(iso: string): string {
  const date = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function dayTitle(date: Date, now: Date): string {
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (date.toDateString() === now.toDateString()) return 'Today';
  if (date.toDateString() === yesterday.toDateString()) return 'Yesterday';
  return date.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    ...(date.getFullYear() === now.getFullYear() ? {} : { year: 'numeric' }),
  });
}

/**
 * Groups newest-first entries by device day. Listens of the same song that follow
 * each other, alone or in the same room, share one row.
 */
export function groupHistory(entries: HistoryEntry[], now: Date = new Date()): HistorySection[] {
  const sections: HistorySection[] = [];

  for (const entry of entries) {
    const title = dayTitle(new Date(entry.startedAt), now);
    let section = sections[sections.length - 1];
    if (!section || section.title !== title) {
      section = { title, data: [] };
      sections.push(section);
    }

    const previous = section.data[section.data.length - 1];
    if (previous?.entry.song.id === entry.song.id && previous.entry.roomId === entry.roomId) {
      previous.count += 1;
    } else {
      section.data.push({ key: entry.id, entry, count: 1 });
    }
  }

  return sections;
}
