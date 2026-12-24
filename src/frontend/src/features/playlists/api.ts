import { api, apiRequest, ApiError } from '../../lib/api/client';
import { getFieldErrors } from '../auth/api';
import { notifyLibraryChanged } from '../library/libraryEvents';

export interface PlaylistOwner {
  id: number;
  username: string;
}

export interface PlaylistSong {
  id: number;
  title: string;
  artist: PlaylistOwner;
  duration_seconds: number;
  /** The song's cover, else its album's; null when there is none. */
  cover?: string | null;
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
  /** One paragraph, up to 200 characters; empty when there is none. */
  description: string;
  /** The cover picture (a time-limited URL), or null for the default art. */
  cover_url: string | null;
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

export interface PlaylistChanges {
  name?: string;
  description?: string;
  /** A new cover picture (sent as a multipart upload). */
  cover?: File;
  /** Clears the cover; do not send together with `cover`. */
  remove_cover?: boolean;
  /** false also takes it off the profile (the server does that). */
  is_public?: boolean;
  is_displayed?: boolean;
}

/** JSON normally; a multipart form when a cover picture is attached. */
function send<T>(method: 'POST' | 'PATCH', path: string, data: PlaylistChanges) {
  if (!(data.cover instanceof File)) {
    return method === 'POST' ? api.post<T>(path, data) : api.patch<T>(path, data);
  }
  const form = new FormData();
  for (const [key, value] of Object.entries(data)) {
    if (value === undefined) continue;
    form.append(key, value instanceof File ? value : String(value));
  }
  return apiRequest<T>(path, { method, body: form });
}

export const playlistApi = {
  /** `pageSize` is optional: the server's default is 20. */
  list: (page = 1, pageSize?: number) =>
    api.get<PlaylistPage>('/playlists/', {
      query: pageSize ? { page, page_size: pageSize } : { page },
    }),

  detail: (id: number) =>
    api.get<PlaylistDetail>(`/playlists/${id}/`),

  create: (name: string, extra: Pick<PlaylistChanges, 'description' | 'cover'> = {}) =>
    send<Playlist>('POST', '/playlists/', {
      name,
      ...extra,
      is_public: false,
      is_displayed: false,
    }).then(notifyLibraryChanged),

  update: (id: number, changes: PlaylistChanges) =>
    send<Playlist>('PATCH', `/playlists/${id}/`, changes).then(notifyLibraryChanged),

  remove: (id: number) =>
    api.delete<void>(`/playlists/${id}/`).then(notifyLibraryChanged),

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

  forUser: (userId: number, page = 1, pageSize?: number) =>
    api.get<PlaylistPage>(`/playlists/users/${userId}/`, {
      query: pageSize ? { page, page_size: pageSize } : { page },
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
    if (error.status === 409) return 'This song is already in the playlist.';
    if (error.status === 400) {
      const fields = Object.keys(getFieldErrors(error) ?? {});
      if (fields.includes('cover')) {
        return 'That picture could not be used. Choose a JPG, PNG or WebP image up to 5 MB.';
      }
      if (fields.includes('description')) {
        return 'The description can be at most 200 characters.';
      }
      return 'Invalid playlist name or song. Please check your input.';
    }
  }

  return 'Unable to complete the request. Please try again.';
}
