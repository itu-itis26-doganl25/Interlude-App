import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { libraryService, type Library } from '@/services';
import type { Album, Playlist, Song } from '@/types/models';

interface LibraryContextValue {
  library: Library | null;
  loading: boolean;
  error: string | null;
  retry: () => Promise<void>;
  isLiked: (songId: string) => boolean;
  toggleLike: (song: Song) => Promise<void>;
  isAlbumSaved: (albumId: string) => boolean;
  toggleAlbumSaved: (album: Album) => Promise<void>;
  isPlaylistSaved: (playlistId: string) => boolean;
  togglePlaylistSaved: (playlist: Playlist) => Promise<void>;
  /** Rejects when the playlist could not be created. */
  createPlaylist: (name: string) => Promise<Playlist>;
  /** Both resolve false when the change could not be saved and was undone. */
  addToPlaylist: (playlistId: string, songId: string) => Promise<boolean>;
  removeFromPlaylist: (playlistId: string, songId: string) => Promise<boolean>;
}

const LibraryContext = createContext<LibraryContextValue | null>(null);

export function LibraryProvider({ children }: { children: ReactNode }) {
  const { status } = useAuth();
  const [library, setLibrary] = useState<Library | null>(null);
  const [loading, setLoading] = useState(status === 'authenticated');
  const [error, setError] = useState<string | null>(null);
  const libraryRef = useRef<Library | null>(null);
  const loadIdRef = useRef(0);

  const commit = useCallback((next: Library | null) => {
    libraryRef.current = next;
    setLibrary(next);
  }, []);

  const load = useCallback(async () => {
    const id = ++loadIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const result = await libraryService.getLibrary();
      if (id === loadIdRef.current) commit(result);
    } catch {
      if (id === loadIdRef.current) setError('Could not load your library.');
    } finally {
      if (id === loadIdRef.current) setLoading(false);
    }
  }, [commit]);

  useEffect(() => {
    if (status === 'authenticated') {
      void load();
      return;
    }
    // Logged out (or still resolving): drop everything and cancel in-flight loads.
    loadIdRef.current += 1;
    commit(null);
    setError(null);
    setLoading(false);
  }, [status, load, commit]);

  const likedIds = useMemo(
    () => new Set(library?.likedSongs.map((song) => song.id) ?? []),
    [library],
  );

  const isLiked = useCallback((songId: string) => likedIds.has(songId), [likedIds]);

  const toggleLike = useCallback(
    async (song: Song) => {
      const before = libraryRef.current;
      if (!before) return;

      const index = before.likedSongs.findIndex((item) => item.id === song.id);
      const wasLiked = index !== -1;
      commit({
        ...before,
        likedSongs: wasLiked
          ? before.likedSongs.filter((item) => item.id !== song.id)
          : [song, ...before.likedSongs],
      });

      try {
        await libraryService.setLiked(song.id, !wasLiked);
      } catch {
        // Undo only this song, so a rollback never clobbers other changes.
        const current = libraryRef.current;
        if (!current) return;
        const without = current.likedSongs.filter((item) => item.id !== song.id);
        const restored = wasLiked
          ? [...without.slice(0, index), song, ...without.slice(index)]
          : without;
        commit({ ...current, likedSongs: restored });
      }
    },
    [commit],
  );

  const savedAlbumIds = useMemo(
    () => new Set(library?.savedAlbums.map((album) => album.id) ?? []),
    [library],
  );

  const isAlbumSaved = useCallback(
    (albumId: string) => savedAlbumIds.has(albumId),
    [savedAlbumIds],
  );

  const toggleAlbumSaved = useCallback(
    async (album: Album) => {
      const before = libraryRef.current;
      if (!before) return;

      const index = before.savedAlbums.findIndex((item) => item.id === album.id);
      const wasSaved = index !== -1;
      commit({
        ...before,
        savedAlbums: wasSaved
          ? before.savedAlbums.filter((item) => item.id !== album.id)
          : [...before.savedAlbums, album],
      });

      try {
        await libraryService.setAlbumSaved(album.id, !wasSaved);
      } catch {
        const current = libraryRef.current;
        if (!current) return;
        const without = current.savedAlbums.filter((item) => item.id !== album.id);
        const restored = wasSaved
          ? [...without.slice(0, index), album, ...without.slice(index)]
          : without;
        commit({ ...current, savedAlbums: restored });
      }
    },
    [commit],
  );

  const isPlaylistSaved = useCallback(
    (playlistId: string) => !!library?.savedPlaylists.some((item) => item.id === playlistId),
    [library],
  );

  const togglePlaylistSaved = useCallback(
    async (playlist: Playlist) => {
      const before = libraryRef.current;
      if (!before) return;

      const index = before.savedPlaylists.findIndex((item) => item.id === playlist.id);
      const wasSaved = index !== -1;
      commit({
        ...before,
        savedPlaylists: wasSaved
          ? before.savedPlaylists.filter((item) => item.id !== playlist.id)
          : [playlist, ...before.savedPlaylists],
      });

      try {
        await libraryService.setPlaylistSaved(playlist.id, !wasSaved);
      } catch {
        const current = libraryRef.current;
        if (!current) return;
        const without = current.savedPlaylists.filter((item) => item.id !== playlist.id);
        const restored = wasSaved
          ? [...without.slice(0, index), playlist, ...without.slice(index)]
          : without;
        commit({ ...current, savedPlaylists: restored });
      }
    },
    [commit],
  );

  const createPlaylist = useCallback(
    async (name: string) => {
      const playlist = await libraryService.createPlaylist(name);
      const current = libraryRef.current;
      if (current) commit({ ...current, playlists: [...current.playlists, playlist] });
      return playlist;
    },
    [commit],
  );

  /** Changes the songs of one playlist, based on what they are right now. */
  const editSongs = useCallback(
    (playlistId: string, edit: (songIds: string[]) => string[]) => {
      const current = libraryRef.current;
      if (!current) return;
      commit({
        ...current,
        playlists: current.playlists.map((playlist) =>
          playlist.id === playlistId ? { ...playlist, songIds: edit(playlist.songIds) } : playlist,
        ),
      });
    },
    [commit],
  );

  const songIdsOf = useCallback(
    (playlistId: string) =>
      libraryRef.current?.playlists.find((playlist) => playlist.id === playlistId)?.songIds,
    [],
  );

  const addToPlaylist = useCallback(
    async (playlistId: string, songId: string) => {
      const before = songIdsOf(playlistId);
      if (!before || before.includes(songId)) return true;
      editSongs(playlistId, (ids) => [...ids, songId]);

      try {
        await libraryService.addSongToPlaylist(playlistId, songId);
        return true;
      } catch {
        editSongs(playlistId, (ids) => ids.filter((id) => id !== songId));
        return false;
      }
    },
    [songIdsOf, editSongs],
  );

  const removeFromPlaylist = useCallback(
    async (playlistId: string, songId: string) => {
      const index = songIdsOf(playlistId)?.indexOf(songId) ?? -1;
      if (index === -1) return true;
      editSongs(playlistId, (ids) => ids.filter((id) => id !== songId));

      try {
        await libraryService.removeSongFromPlaylist(playlistId, songId);
        return true;
      } catch {
        editSongs(playlistId, (ids) =>
          ids.includes(songId) ? ids : [...ids.slice(0, index), songId, ...ids.slice(index)],
        );
        return false;
      }
    },
    [songIdsOf, editSongs],
  );

  const value = useMemo<LibraryContextValue>(
    () => ({
      library,
      loading,
      error,
      retry: load,
      isLiked,
      toggleLike,
      isAlbumSaved,
      toggleAlbumSaved,
      isPlaylistSaved,
      togglePlaylistSaved,
      createPlaylist,
      addToPlaylist,
      removeFromPlaylist,
    }),
    [
      library,
      loading,
      error,
      load,
      isLiked,
      toggleLike,
      isAlbumSaved,
      toggleAlbumSaved,
      isPlaylistSaved,
      togglePlaylistSaved,
      createPlaylist,
      addToPlaylist,
      removeFromPlaylist,
    ],
  );

  return <LibraryContext.Provider value={value}>{children}</LibraryContext.Provider>;
}

export function useLibrary(): LibraryContextValue {
  const context = useContext(LibraryContext);
  if (!context) throw new Error('useLibrary must be used within a LibraryProvider');
  return context;
}
