import type { Album, Song } from '@/types/models';
import { albums, songs } from './musicService';
import type { StudioSummary } from './userService';

export type StudioRange = '7d' | '30d' | '90d';

export interface Metric {
  value: number;
  previous: number; // bir önceki eşit uzunluktaki dönem
}

export interface StudioAnalytics {
  range: StudioRange;
  totalPlays: Metric;
  totalLikes: Metric; // likes given to the musician's songs within the range
  uniqueListeners: Metric;
  roomPlays: Metric;
  /** 0-100; left out when nothing was started. */
  completionRate?: Metric;
  /** Left out when the server does not count them. */
  newFollowers?: Metric;
  playsOverTime: { date: string; plays: number }[];
  topSongs: { song: Song; plays: number }[];
  albumPerformance: { album: Album; plays: number }[];
}

export interface UploadFile {
  uri: string;
  name: string;
  /** In bytes; null when the system does not tell. */
  size: number | null;
}

export interface SongUpload {
  title: string;
  albumId: string | null;
  trackNumber: number | null;
  /** Names from the server's fixed list. */
  genres: string[];
  rightsConfirmed: boolean;
  publish: boolean;
  audio: UploadFile;
  cover: UploadFile | null;
}

export interface UploadOptions {
  albums: { id: string; title: string }[];
  genres: string[];
}

/** For the logged-in musician. */
export interface StudioService {
  getAnalytics(range: StudioRange): Promise<StudioAnalytics>;
  /** The figures for the profile card. */
  getSummary(): Promise<StudioSummary>;
  getUploadOptions(): Promise<UploadOptions>;
  /** Fails with an ApiError whose `fields` name the refused ones. */
  uploadSong(input: SongUpload): Promise<void>;
}

// ---------- Mock implementation ----------

const delay = (ms = 600) => new Promise<void>((r) => setTimeout(r, ms));

const DAYS: Record<StudioRange, number> = { '7d': 7, '30d': 30, '90d': 90 };
const SCALE: Record<StudioRange, number> = { '7d': 0.02, '30d': 0.08, '90d': 0.2 };

export const mockStudioService: StudioService = {
  async getAnalytics(range) {
    await delay();
    const days = DAYS[range];
    const scale = SCALE[range];

    const playsOverTime = Array.from({ length: days }, (_, i) => {
      const d = new Date();
      d.setDate(d.getDate() - (days - 1 - i));
      const plays = Math.round(420 + 160 * Math.sin(i / 4) + ((i * 13) % 90) + i * 2);
      return { date: d.toISOString(), plays };
    });

    const total = playsOverTime.reduce((sum, p) => sum + p.plays, 0);
    const unique = Math.round(total * 0.46);
    const likes = Math.round(total * 0.08);
    const byPlays = <T extends { plays: number }>(list: T[]) =>
      [...list].sort((a, b) => b.plays - a.plays);
    const metric = (value: number, ratio: number) => ({
      value,
      previous: Math.round(value * ratio),
    });

    return {
      range,
      totalPlays: metric(total, 0.89),
      totalLikes: metric(likes, 0.91),
      uniqueListeners: metric(unique, 0.94),
      roomPlays: metric(Math.round(total * 0.18), 0.9),
      newFollowers: metric(Math.round(total * 0.012), 1.08),
      completionRate: { value: 68, previous: 64 },
      playsOverTime,
      topSongs: byPlays(
        songs.map((song) => ({ song, plays: Math.round((song.playCount ?? 0) * scale) })),
      ),
      albumPerformance: byPlays(
        albums.map((album) => ({
          album,
          plays: Math.round(
            songs
              .filter((s) => s.albumId === album.id)
              .reduce((sum, s) => sum + (s.playCount ?? 0), 0) * scale,
          ),
        })),
      ),
    };
  },

  async getSummary() {
    await delay();
    return { totalPlays: 12_400, last7Days: [320, 410, 380, 520, 610, 580, 790] };
  },

  async getUploadOptions() {
    await delay();
    return {
      albums: albums.map(({ id, title }) => ({ id, title })),
      genres: ['Electronic', 'Jazz', 'Pop', 'Rock'],
    };
  },

  async uploadSong() {
    await delay();
  },
};
