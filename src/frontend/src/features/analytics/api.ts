// Owner: E (Efe). Analytics API calls for the web app (WBS-13.1, WBS-12.2). Aggregates only (FR-39).

import { api } from '../../lib/api/client';
import type { Artist } from '../catalogue/api';

export const RANGES = ['7d', '30d', '90d'] as const;
export type RangeName = (typeof RANGES)[number];

/** A figure and the same figure for the period of the same length just before. */
export interface Metric<T = number> {
  value: T;
  previous: T;
}

/** Percentage 0-100; null when no listen started in the period. */
export type RateMetric = Metric<number | null>;

/** GET /api/analytics/studio/ */
export interface StudioFigures {
  range: {
    name: RangeName;
    start: string;
    end: string;
    previous_start: string;
    previous_end: string;
    tz: string;
  };
  plays: Metric;
  unique_listeners: Metric;
  listening_seconds: Metric;
  completion_rate: RateMetric;
  skip_rate: RateMetric;
  room_plays: Metric;
  solo_plays: Metric;
  likes: Metric;
  new_followers: Metric;
}

export interface TrackStats {
  song_id: number;
  title: string;
  plays: number;
  skips: number;
  completions: number;
  likes: number;
}

/** Plays of one day; `period` is an ISO date (YYYY-MM-DD). */
export interface PlaysPoint {
  period: string;
  plays: number;
}

/** GET /api/analytics/dashboard/: `tracks` holds every own track, most played first. */
export interface DashboardStats {
  range: { start: string; end: string; interval: string; tz: string };
  total_plays: number;
  total_likes: number;
  tracks: TrackStats[];
  top_tracks: TrackStats[];
  plays_over_time: PlaysPoint[];
}

export interface DashboardData {
  figures: StudioFigures;
  stats: DashboardStats;
}

/**
 * GET /api/analytics/my-stats/: the signed-in user's own listening. Each list holds up
 * to 5 entries, most played first.
 */
export interface ListenerStats {
  range: { name: RangeName; start: string; end: string; tz: string };
  plays: number;
  listening_seconds: number;
  top_songs: {
    song: { id: number; title: string; artist: Artist; cover: string | null };
    plays: number;
  }[];
  top_artists: { artist: Artist & { display_name: string }; plays: number }[];
  top_albums: {
    album: { id: number; title: string; artist: Artist; cover: string | null };
    plays: number;
  }[];
  top_genres: { name: string; plays: number }[];
}

export const analyticsApi = {
  /** `top` lists more top songs than the usual 5 (the profile's "On repeat" asks for 30). */
  listenerStats: (range: RangeName, top?: number) =>
    api.get<ListenerStats>('/analytics/my-stats/', { query: top ? { range, top } : { range } }),
  /**
   * Everything the dashboard shows for one range. The second call uses the dates the
   * first one answered with, so both cover the same days (server time zone) even when
   * the browser is in another time zone.
   */
  async dashboard(range: RangeName): Promise<DashboardData> {
    const figures = await api.get<StudioFigures>('/analytics/studio/', { query: { range } });
    const { start, end } = figures.range;
    const stats = await api.get<DashboardStats>('/analytics/dashboard/', { query: { start, end } });
    return { figures, stats };
  },
};
