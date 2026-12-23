// Discovery API integration (WBS-7.5): the browse feed and the user's recently played songs.

import { api } from '../../lib/api/client';
import type { Room } from '../rooms/api';

export interface DiscoveryArtist {
  id: number;
  username: string;
}

/** Song card of the discovery lists. It never carries the audio file. */
export interface DiscoverySong {
  id: number;
  title: string;
  artist: DiscoveryArtist;
  album: number | null;
  album_title: string | null;
  genre: string;
  cover: string | null;
  duration_seconds: number | null;
}

export interface DiscoveryAlbum {
  id: number;
  title: string;
  artist: DiscoveryArtist;
  description: string;
  cover: string | null;
  release_date: string | null;
  song_count: number;
  created_at: string;
  updated_at: string;
}

/**
 * A genre on the search page and its published songs. Listed most played first,
 * but play counts are not sent (FR-39: only musicians see their own figures).
 */
export interface PopularGenre {
  name: string;
  song_count: number;
}

/** GET /api/analytics/browse/: up to 10 of each. */
export interface BrowseFeed {
  rooms: Room[];
  trending: DiscoverySong[];
  new_songs: DiscoverySong[];
  /** Optional for older deployed backends; standalone songs only. */
  new_singles?: (DiscoverySong & { created_at: string })[];
  new_albums: DiscoveryAlbum[];
}

export const discoveryApi = {
  browse: () => api.get<BrowseFeed>('/analytics/browse/'),
  /** The signed-in user's own last 10 distinct songs, last played first. */
  recentlyPlayed: () => api.get<DiscoverySong[]>('/analytics/recently-played/'),
  /** Up to 12 genres with published songs, most played in the last 30 days first. */
  popularGenres: () => api.get<PopularGenre[]>('/analytics/popular-genres/'),
};
