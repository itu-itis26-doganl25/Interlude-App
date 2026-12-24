import { useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { listeningService } from '@/services';
import type { Song } from '@/types/models';
import { distinctSongs } from '@/utils/history';

const RECENT_LIMIT = 4;

/** The signed-in user's latest songs, reloaded whenever the screen gets focus. */
export function useRecentSongs(enabled: boolean): Song[] {
  const [songs, setSongs] = useState<Song[]>([]);

  useFocusEffect(
    useCallback(() => {
      if (!enabled) return;
      let active = true;
      listeningService.getHistory().then(
        (page) => {
          if (!active) return;
          setSongs(distinctSongs(page.items.map((item) => item.song)).slice(0, RECENT_LIMIT));
        },
        // Only this section disappears; the rest of the profile is unaffected.
        () => {
          if (active) setSongs([]);
        },
      );
      return () => {
        active = false;
      };
    }, [enabled]),
  );

  return enabled ? songs : [];
}
