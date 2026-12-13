import { api, ApiError } from '../../lib/api/client';

export interface PlaylistOwner {
  id: number;
  username: string;
}

export interface PlaylistSong {
  id: number;
  title: string;
  artist: PlaylistOwner;
  duration_seconds: number;
  /** Whether the viewer likes the song (the heart on each row). */
  is_liked: boolean;
}

export interface PlaylistItem {
  id: number;
  position: number;
  song: PlaylistSong | null;
  is_playable: boolean;
  added_at: string;
}

export interface Playlist {
  id: number;
  name: string;
  /** Any signed-in user can open it (e.g. from a link) and save it. */
  is_public: boolean;
  /** Also listed on the owner's profile; only a public playlist can be. */
  is_displayed: boolean;
  owner: PlaylistOwner;
  item_count: number;
  created_at: string;
  updated_at: string;
}

export interface PlaylistDetail extends Playlist {
  items: PlaylistItem[];
}

export interface PlaylistPage {
  count: number;
  next: string | null;
  previous: string | null;
  results: Playlist[];
}

interface PlaylistChanges {
  name?: string;
  /** false also takes it off the profile (the server does that). */
  is_public?: boolean;
  is_displayed?: boolean;
}

export const playlistApi = {
  /** `pageSize` is optional: the server's default is 20. */
  list: (page = 1, pageSize?: number) =>
    api.get<PlaylistPage>('/playlists/', {
      query: pageSize ? { page, page_size: pageSize } : { page },
    }),

  detail: (id: number) =>
    api.get<PlaylistDetail>(`/playlists/${id}/`),

  create: (name: string) =>
    api.post<Playlist>('/playlists/', {
      name,
      is_public: false,
      is_displayed: false,
    }),

  update: (id: number, changes: PlaylistChanges) =>
    api.patch<Playlist>(`/playlists/${id}/`, changes),

  remove: (id: number) =>
    api.delete<void>(`/playlists/${id}/`),

  addSong: (id: number, songId: number) =>
    api.post<PlaylistItem>(`/playlists/${id}/items/`, {
      song: songId,
    }),

  /** Appends the album's songs in track order; songs already there are skipped. */
  addAlbum: (id: number, albumId: number) =>
    api.post<AddAlbumResult>(`/playlists/${id}/albums/`, {
      album: albumId,
    }),

  removeSong: (id: number, itemId: number) =>
    api.delete<void>(`/playlists/${id}/items/${itemId}/`),

  forUser: (userId: number, page = 1) =>
    api.get<PlaylistPage>(`/playlists/users/${userId}/`, {
      query: { page },
    }),
};

export function getPlayableSongIds(
  items: readonly PlaylistItem[],
): number[] {
  return [...items]
    .sort((a, b) => a.position - b.position)
    .flatMap((item) =>
      item.is_playable && item.song ? [item.song.id] : [],
    );
}

export interface AddAlbumResult {
  added: PlaylistItem[];
  skipped: number;
}

export function playlistErrorMessage(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.status === 401) return 'Please sign in to continue.';
    if (error.status === 403) return 'Permission denied.';
    if (error.status === 404) return 'Playlist not found.';
    if (error.status === 400) {
      return 'Invalid playlist name or song. Please check your input.';
    }
  }

  return 'Unable to complete the request. Please try again.';
}
