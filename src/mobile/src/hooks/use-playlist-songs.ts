import { useCallback, useEffect, useState } from 'react';
import { musicService } from '@/services';
import type { Song } from '@/types/models';

const LOAD_ERROR = 'Could not load the songs. Please try again.';

/**
 * The songs behind a playlist's ids. Songs already known are kept, so adding and
 * removing show at once without loading the list again.
 */
export function usePlaylistSongs(songIds: string[]) {
  /** null: the song no longer exists. */
  const [known, setKnown] = useState<Record<string, Song | null>>({});
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);
  const missingKey = songIds.filter((id) => !(id in known)).join('|');

  useEffect(() => {
    if (!missingKey) return;
    let active = true;
    const ids = missingKey.split('|');
    musicService.getSongs(ids).then(
      (found) => {
        if (!active) return;
        setKnown((current) => {
          const next = { ...current };
          for (const id of ids) next[id] = found.find((song) => song.id === id) ?? null;
          return next;
        });
        setError(null);
      },
      () => active && setError(LOAD_ERROR),
    );
    return () => {
      active = false;
    };
  }, [missingKey, attempt]);

  /** Spares a request for a song the app already has, such as a search result. */
  const remember = useCallback((song: Song) => {
    setKnown((current) => ({ ...current, [song.id]: song }));
  }, []);

  const retry = useCallback(() => {
    setError(null);
    setAttempt((value) => value + 1);
  }, []);

  const songs = songIds.map((id) => known[id]).filter((song): song is Song => !!song);

  return {
    songs,
    loading: !!missingKey && !error,
    error: missingKey ? error : null,
    retry,
    remember,
  };
}
