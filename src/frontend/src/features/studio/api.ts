// Owner: A (Şevval). Studio: musicians upload and manage their songs and albums
// (WBS-6.1 media upload, using the catalogue API from WBS-5.1).
// Backend: /api/catalogue/songs/ and /api/catalogue/albums/ (create, edit, delete, mine).

import { api, ApiError, apiRequest } from '../../lib/api/client';
import type { Album, Page, Song } from '../catalogue/api';

/** Same limits and types as the backend (MAX_*_UPLOAD_MB defaults, catalogue/validators.py). */
export const MAX_AUDIO_MB = 50;
export const MAX_IMAGE_MB = 5;
export const AUDIO_EXTENSIONS = ['mp3', 'wav', 'ogg', 'flac', 'm4a'];
export const IMAGE_EXTENSIONS = ['jpg', 'jpeg', 'png', 'webp'];
export const TITLE_MAX = 200;
/** Same as MAX_GENRES_PER_SONG in catalogue/serializers.py. */
export const MAX_GENRES = 6;

export const STUDIO_PAGE_SIZE = 20;

/** A song as its owner sees it (the catalogue song plus the rights tick). */
export interface StudioSong extends Song {
  rights_confirmed: boolean;
}

/** What the song form sends. Files are only sent when chosen. */
export interface SongInput {
  title: string;
  albumId: number | null;
  trackNumber: number | null;
  /** Names from the fixed genre list (/api/catalogue/genres/). */
  genres: string[];
  rightsConfirmed: boolean;
  publish: boolean;
  audio?: File | null;
  cover?: File | null;
}

export interface AlbumInput {
  title: string;
  description: string;
  releaseDate: string;
  cover?: File | null;
}

function songForm(input: SongInput): FormData {
  const form = new FormData();
  form.set('title', input.title.trim());
  // Empty album / track number mean "none" (the API reads '' as null).
  form.set('album', input.albumId ? String(input.albumId) : '');
  form.set('track_number', input.albumId && input.trackNumber ? String(input.trackNumber) : '');
  // A list in a form is the same key repeated: genres=Jazz&genres=Soul.
  for (const name of input.genres) form.append('genres', name);
  form.set('rights_confirmed', String(input.rightsConfirmed));
  form.set('is_published', String(input.publish));
  if (input.audio) form.set('audio_file', input.audio);
  if (input.cover) form.set('cover', input.cover);
  return form;
}

function albumForm(input: AlbumInput): FormData {
  const form = new FormData();
  form.set('title', input.title.trim());
  form.set('description', input.description.trim());
  form.set('release_date', input.releaseDate);
  if (input.cover) form.set('cover', input.cover);
  return form;
}

export const studioApi = {
  mySongs: (page = 1) =>
    api.get<Page<StudioSong>>('/catalogue/songs/mine/', {
      query: { page, page_size: STUDIO_PAGE_SIZE },
    }),

  /** All own albums for the album picker (a musician rarely has more than 100). */
  myAlbums: () =>
    api.get<Page<Album>>('/catalogue/albums/mine/', { query: { page_size: 100 } }),

  song: (id: number) => api.get<StudioSong>(`/catalogue/songs/${id}/`),

  uploadSong: (input: SongInput) =>
    apiRequest<StudioSong>('/catalogue/songs/', { method: 'POST', body: songForm(input) }),

  updateSong: async (id: number, input: SongInput) => {
    const saved = await apiRequest<StudioSong>(`/catalogue/songs/${id}/`, {
      method: 'PATCH',
      body: songForm(input),
    });
    // A form can't carry an empty list (no `genres` key means "unchanged"),
    // so clearing every genre takes one more, JSON request.
    if (input.genres.length === 0 && saved.genres.length > 0) {
      return api.patch<StudioSong>(`/catalogue/songs/${id}/`, { genres: [] });
    }
    return saved;
  },

  setPublished: (id: number, published: boolean) =>
    api.patch<StudioSong>(`/catalogue/songs/${id}/`, { is_published: published }),

  deleteSong: (id: number) => api.delete<void>(`/catalogue/songs/${id}/`),

  createAlbum: (input: AlbumInput) =>
    apiRequest<Album>('/catalogue/albums/', { method: 'POST', body: albumForm(input) }),

  updateAlbum: (id: number, input: AlbumInput) =>
    apiRequest<Album>(`/catalogue/albums/${id}/`, { method: 'PATCH', body: albumForm(input) }),

  deleteAlbum: (id: number) => api.delete<void>(`/catalogue/albums/${id}/`),
};

/** Field errors from the API envelope ({error: {fields: {name: [messages]}}}), one line each. */
export function fieldErrors(err: unknown): Record<string, string> {
  if (!(err instanceof ApiError)) return {};
  const details = err.details as { error?: { fields?: Record<string, unknown> } } | undefined;
  const fields = details?.error?.fields;
  if (!fields || typeof fields !== 'object') return {};
  const result: Record<string, string> = {};
  for (const [name, value] of Object.entries(fields)) {
    result[name] = Array.isArray(value) ? value.map(String).join(' ') : String(value);
  }
  return result;
}

export function studioErrorMessage(err: unknown): string {
  if (err instanceof ApiError) {
    if (err.status === 401) return 'Your session has ended. Please sign in again.';
    if (err.status === 403) return 'Only musicians can upload music, and only to their own songs and albums.';
    if (err.status === 404) return 'This song or album no longer exists.';
    if (err.status === 413) return `The file is too large to upload.`;
    if (err.status >= 500) return 'The server could not save this right now. Please try again.';
    if (err.status === 400) return 'Please check the highlighted fields.';
    return err.message;
  }
  return 'Could not reach the server. Check your connection and try again.';
}

function extension(name: string): string {
  const dot = name.lastIndexOf('.');
  return dot === -1 ? '' : name.slice(dot + 1).toLowerCase();
}

/** Checks a chosen file before uploading; returns the problem, or '' when it is fine. */
export function checkFile(file: File, kind: 'audio' | 'image'): string {
  const allowed = kind === 'audio' ? AUDIO_EXTENSIONS : IMAGE_EXTENSIONS;
  const maxMb = kind === 'audio' ? MAX_AUDIO_MB : MAX_IMAGE_MB;
  if (!allowed.includes(extension(file.name))) {
    return `Choose a ${allowed.map((ext) => ext.toUpperCase()).join(', ')} file.`;
  }
  if (file.size > maxMb * 1024 * 1024) return `The file is too large (max ${maxMb} MB).`;
  return '';
}

/** "night_drive-final.mp3" → "night drive final": a starting title from the file name. */
export function titleFromFileName(name: string): string {
  const dot = name.lastIndexOf('.');
  const base = dot > 0 ? name.slice(0, dot) : name;
  return base.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, TITLE_MAX);
}

export function fileSize(bytes: number): string {
  return bytes >= 1024 * 1024
    ? `${(bytes / (1024 * 1024)).toFixed(1)} MB`
    : `${Math.max(1, Math.round(bytes / 1024))} KB`;
}
