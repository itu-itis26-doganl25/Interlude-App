import { useCallback, useEffect, useState } from 'react';
import { ApiError, libraryService } from '@/services';
import type { Playlist } from '@/types/models';

export const PLAYLIST_NOT_FOUND = 'This playlist could not be found.';
const LOAD_ERROR = 'Could not load this playlist. Please try again.';

/** A playlist that is not the user's own. Pass null to load nothing. */
export function useSharedPlaylist(playlistId: string | null) {
  const [playlist, setPlaylist] = useState<Playlist | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    if (!playlistId) return;
    let active = true;
    libraryService.getPlaylist(playlistId).then(
      (found) => active && setPlaylist(found),
      (reason) => {
        if (!active) return;
        const missing = reason instanceof ApiError && reason.status === 404;
        setError(missing ? PLAYLIST_NOT_FOUND : LOAD_ERROR);
      },
    );
    return () => {
      active = false;
    };
  }, [playlistId, attempt]);

  const retry = useCallback(() => {
    setError(null);
    setAttempt((value) => value + 1);
  }, []);

  return { playlist: playlist?.id === playlistId ? playlist : null, error, retry };
}
