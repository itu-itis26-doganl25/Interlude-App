import type { Album, Playlist, Song, User } from '@/types/models';
import { getMockSessionUser } from './authService';
import { albums, artists, songs } from './musicService';

export interface Library {
  likedSongs: Song[];
  savedAlbums: Album[];
  followedArtists: User[];
  playlists: Playlist[];
  /** Playlists of other people the user kept, newest first. */
  savedPlaylists: Playlist[];
}

export interface LibraryService {
  getLibrary(): Promise<Library>;
  setLiked(songId: string, liked: boolean): Promise<void>;
  setAlbumSaved(albumId: string, saved: boolean): Promise<void>;
  setPlaylistSaved(playlistId: string, saved: boolean): Promise<void>;
  /** Any playlist the user may see, with the ids of its songs. */
  getPlaylist(playlistId: string): Promise<Playlist>;
  /** Returns the new, empty playlist of the logged-in user. */
  createPlaylist(name: string): Promise<Playlist>;
  /** A song is in a playlist at most once. */
  addSongToPlaylist(playlistId: string, songId: string): Promise<void>;
  removeSongFromPlaylist(playlistId: string, songId: string): Promise<void>;
}

const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

// Mock state. WBS-14.3 replaces this whole file with REST calls.
let likedIds: string[] = ['s1', 's2'];

let savedAlbumIds: string[] = albums.slice(0, 2).map((album) => album.id);
let createdCount = 0;

const mockPlaylists: Playlist[] = [
  {
    id: 'p1',
    name: 'Late Night Drive',
    ownerId: 'u1',
    coverUrl: null,
    songIds: ['s1', 's3', 's4'],
    createdAt: '2026-10-01T20:00:00.000Z',
  },
  {
    id: 'p2',
    name: 'Focus',
    ownerId: 'u1',
    coverUrl: null,
    songIds: ['s2'],
    createdAt: '2026-10-12T09:30:00.000Z',
  },
];

export const mockLibraryService: LibraryService = {
  async getLibrary() {
    await wait(300);
    return {
      likedSongs: likedIds
        .map((id) => songs.find((song) => song.id === id))
        .filter((song): song is Song => song !== undefined),
      savedAlbums: savedAlbumIds
        .map((id) => albums.find((album) => album.id === id))
        .filter((album): album is Album => album !== undefined),
      followedArtists: artists.filter((artist) => artist.role === 'musician').slice(0, 3),
      playlists: mockPlaylists.map((playlist) => ({ ...playlist, songIds: [...playlist.songIds] })),
      savedPlaylists: [],
    };
  },

  async setLiked(songId, liked) {
    await wait(150);
    if (liked) {
      if (!likedIds.includes(songId)) likedIds = [songId, ...likedIds];
    } else {
      likedIds = likedIds.filter((id) => id !== songId);
    }
  },

  async setAlbumSaved(albumId, saved) {
    await wait(150);
    const others = savedAlbumIds.filter((id) => id !== albumId);
    savedAlbumIds = saved ? [...others, albumId] : others;
  },

  async setPlaylistSaved() {
    // The mock has no playlists of other people.
  },

  async getPlaylist(playlistId) {
    await wait(150);
    const playlist = findPlaylist(playlistId);
    return { ...playlist, songIds: [...playlist.songIds] };
  },

  async createPlaylist(name) {
    await wait(300);
    createdCount += 1;
    const playlist: Playlist = {
      id: `p-new-${createdCount}`,
      name,
      ownerId: getMockSessionUser()?.id ?? 'u1',
      coverUrl: null,
      songIds: [],
      createdAt: new Date().toISOString(),
    };
    mockPlaylists.push(playlist);
    return { ...playlist, songIds: [] };
  },

  async addSongToPlaylist(playlistId, songId) {
    await wait(150);
    const playlist = findPlaylist(playlistId);
    if (!playlist.songIds.includes(songId)) playlist.songIds = [...playlist.songIds, songId];
  },

  async removeSongFromPlaylist(playlistId, songId) {
    await wait(150);
    const playlist = findPlaylist(playlistId);
    playlist.songIds = playlist.songIds.filter((id) => id !== songId);
  },
};

function findPlaylist(id: string): Playlist {
  const playlist = mockPlaylists.find((item) => item.id === id);
  if (!playlist) throw new Error('Playlist not found');
  return playlist;
}
