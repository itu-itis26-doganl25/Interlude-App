// Owner: A (Şevval). Library API (/api/library/): saved albums and other
// people's playlists the user keeps. See src/backend/apps/library/README.md.

import { api } from '../../lib/api/client';
import type { Album, Page, Song } from '../catalogue/api';
import type { Playlist, PlaylistPage } from '../playlists/api';
import { notifyLibraryChanged } from './libraryEvents';

/** An album the user saved, as in the catalogue, plus when they saved it. */
export interface SavedAlbum extends Album {
  saved_at: string;
}

/** Someone else's playlist the user saved, plus when they saved it. */
export interface SavedPlaylist extends Playlist {
  saved_at: string;
}

export interface SavedPlaylistPage extends Omit<PlaylistPage, 'results'> {
  results: SavedPlaylist[];
}

/** One section of the overview: the newest `limit` items and the full count. */
export interface LibrarySection<T> {
  count: number;
  results: T[];
}

/** GET /api/library/: the sections "My library" shows (liked songs and artists are left out here). */
export interface LibraryOverview {
  /** Only the count is used here; the songs are on the Liked songs page. */
  liked_songs: LibrarySection<Song>;
  playlists: LibrarySection<Playlist>;
  saved_albums: LibrarySection<SavedAlbum>;
  saved_playlists: LibrarySection<SavedPlaylist>;
}

/** My library shows this many of each type at first; "Show more" loads this many more. */
export const LIBRARY_PAGE_SIZE = 10;

/** Answer of save and unsave. */
export interface SaveStatus {
  saved: boolean;
}

/**
 * Answer of the saved-status call. `can_save` is false for the user's own
 * playlists and for hidden or unknown ones: show no save button then.
 */
export interface SaveState extends SaveStatus {
  can_save: boolean;
}

/** Liked songs per page on the Liked songs page. */
export const LIKED_PAGE_SIZE = 100;

export const libraryApi = {
  /** The user's liked songs, most recently liked first (always private). */
  likedSongs: (page = 1) =>
    api.get<Page<Song>>('/catalogue/songs/liked/', {
      query: { page, page_size: LIKED_PAGE_SIZE },
    }),

  overview: (limit = LIBRARY_PAGE_SIZE) =>
    api.get<LibraryOverview>('/library/', { query: { limit } }),

  savedAlbums: (page = 1, pageSize = LIBRARY_PAGE_SIZE) =>
    api.get<Page<SavedAlbum>>('/library/albums/', { query: { page, page_size: pageSize } }),

  /** Whether the user saved this album, and whether they may save it at all. */
  albumSaved: (id: number) => api.get<SaveState>(`/library/albums/${id}/`),

  saveAlbum: (id: number) => api.post<SaveStatus>(`/library/albums/${id}/`).then(notifyLibraryChanged),

  unsaveAlbum: (id: number) => api.delete<SaveStatus>(`/library/albums/${id}/`).then(notifyLibraryChanged),

  savedPlaylists: (page = 1, pageSize = LIBRARY_PAGE_SIZE) =>
    api.get<SavedPlaylistPage>('/library/playlists/', { query: { page, page_size: pageSize } }),

  /** Whether the user saved this playlist, and whether they may save it at all. */
  playlistSaved: (id: number) => api.get<SaveState>(`/library/playlists/${id}/`),

  savePlaylist: (id: number) => api.post<SaveStatus>(`/library/playlists/${id}/`).then(notifyLibraryChanged),

  unsavePlaylist: (id: number) => api.delete<SaveStatus>(`/library/playlists/${id}/`).then(notifyLibraryChanged),
};
