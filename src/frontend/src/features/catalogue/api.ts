// Owner: A (Şevval). Catalogue API integration (WBS-7.2).
// Backend: /api/catalogue/ (WBS-5.1 songs and albums) and /api/search/ (WBS-7.1).

import { api } from '../../lib/api/client';

export interface Artist {
  id: number;
  username: string;
}

export interface Song {
  id: number;
  title: string;
  artist: Artist;
  album: number | null;
  album_title: string | null;
  track_number: number | null;
  /** Names from the fixed genre list, sorted, e.g. ["Jazz", "Soul"]; may be empty. */
  genres: string[];
  cover: string | null;
  duration_seconds: number | null;
  is_published: boolean;
  like_count: number;
  is_liked: boolean;
  created_at: string;
}

export interface Album {
  id: number;
  title: string;
  artist: Artist;
  description: string;
  cover: string | null;
  release_date: string | null;
  song_count: number;
  created_at: string;
}

export interface AlbumDetail extends Album {
  songs: Song[];
}

/** One entry of the fixed list songs pick their genres from. */
export interface Genre {
  id: number;
  name: string;
}

export interface Page<T> {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
}

/** `shuffle` needs a `seed`: the same seed keeps the same random order across pages. */
export type SongOrdering = '-created_at' | '-play_count' | 'title' | 'shuffle';
export type AlbumOrdering = '-created_at' | 'title' | '-release_date';

export interface SongQuery {
  page?: number;
  pageSize?: number;
  search?: string;
  genre?: string;
  artist?: number;
  /** true leaves out drafts (a musician otherwise gets their own too). */
  published?: boolean;
  ordering?: SongOrdering;
  seed?: number;
}

export interface AlbumQuery {
  page?: number;
  search?: string;
  ordering?: AlbumOrdering;
}

// Combined search (WBS-7.1): compact rows, top `limit` per section plus the total count.
export interface SongResult {
  id: number;
  title: string;
  artist: Artist;
  album: number | null;
  album_title: string | null;
  genres: string[];
  cover: string | null;
  duration_seconds: number | null;
  is_liked: boolean;
}

export interface AlbumResult {
  id: number;
  title: string;
  artist: Artist;
  cover: string | null;
  release_date: string | null;
  song_count: number;
}

/** Extra fields of a person row (WBS-4.3); the caller is never in the results. */
export interface PersonFields {
  display_name?: string;
  avatar_url?: string | null;
  role?: 'listener' | 'musician' | 'admin';
  is_following?: boolean;
}

export interface ArtistResult extends PersonFields {
  id: number;
  username: string;
  song_count: number;
}

export interface RoomResult {
  id: number;
  name: string;
  host: Artist;
  participant_count: number;
  capacity: number;
  current_song: { id: number; title: string } | null;
}

export interface UserResult extends PersonFields {
  id: number;
  username: string;
}

export interface Section<T> {
  count: number;
  results: T[];
}

export interface SearchResponse {
  query: string;
  songs: Section<SongResult>;
  albums: Section<AlbumResult>;
  artists: Section<ArtistResult>;
  rooms: Section<RoomResult>;
  users: Section<UserResult>;
}

/** `?type=` asks for one section, paginated like the catalogue lists. */
export type SearchType = 'song' | 'album' | 'artist' | 'room' | 'user';

/** Answer of like/unlike (WBS-5.2). */
export interface LikeStatus {
  liked: boolean;
  like_count: number;
}

export const PAGE_SIZE = 20;

const blank = (value?: string) => value?.trim() || undefined;

export const catalogueApi = {
  songs: ({ page = 1, pageSize = PAGE_SIZE, search, genre, artist, published, ordering, seed }: SongQuery = {}) =>
    api.get<Page<Song>>('catalogue/songs/', {
      query: {
        page, page_size: pageSize, search: blank(search), genre: blank(genre), artist, ordering,
        is_published: published,
        seed: ordering === 'shuffle' ? seed : undefined,
      },
    }),

  song: (id: string | number) => api.get<Song>(`catalogue/songs/${encodeURIComponent(id)}/`),

  like: (id: number) => api.post<LikeStatus>(`catalogue/songs/${id}/like/`),

  unlike: (id: number) => api.delete<LikeStatus>(`catalogue/songs/${id}/like/`),

  albums: ({ page = 1, search, ordering }: AlbumQuery = {}) =>
    api.get<Page<Album>>('catalogue/albums/', {
      query: { page, page_size: PAGE_SIZE, search: blank(search), ordering },
    }),

  album: (id: string | number) =>
    api.get<AlbumDetail>(`catalogue/albums/${encodeURIComponent(id)}/`),

  /** Genres that have published songs: the browse filter's options. */
  genres: () => api.get<string[]>('catalogue/songs/genres/'),

  /** Every genre a song can have: the options for an upload/edit genre picker. */
  allGenres: () => api.get<Genre[]>('catalogue/genres/'),

  search: (q: string, limit = 5) =>
    api.get<SearchResponse>('search/', { query: { q: q.trim(), limit } }),

  searchType: <T>(q: string, type: SearchType, page = 1) =>
    api.get<Page<T>>('search/', { query: { q: q.trim(), type, page, page_size: PAGE_SIZE } }),
};
