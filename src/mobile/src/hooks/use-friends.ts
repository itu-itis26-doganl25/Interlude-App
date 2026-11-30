import { useCallback, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from 'expo-router';
import { userService, type Friend } from '@/services';

const POLL_INTERVAL_MS = 30_000;
const ERROR_MESSAGE = 'Could not load your friends. Please try again.';

/** Listening friends first; each group by name. */
const byActivityThenName = (a: Friend, b: Friend) =>
  Number(b.nowPlaying !== null) - Number(a.nowPlaying !== null) ||
  a.user.displayName.localeCompare(b.user.displayName);

/** The friends list, kept fresh while the screen is visible. */
export function useFriends() {
  const [friends, setFriends] = useState<Friend[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const requestRef = useRef<Promise<void> | null>(null);

  /** Joins the running request instead of starting a second one. */
  const load = useCallback(() => {
    if (!requestRef.current) {
      requestRef.current = userService
        .getFriends()
        .then((result) => {
          setFriends([...result].sort(byActivityThenName));
          setFailed(false);
        })
        .catch(() => {
          // An older list stays on screen; the error shows only without one.
          setFailed(true);
        })
        .finally(() => {
          requestRef.current = null;
        });
    }
    return requestRef.current;
  }, []);

  useFocusEffect(
    useCallback(() => {
      let timer: ReturnType<typeof setInterval> | null = null;
      const stop = () => {
        if (timer !== null) clearInterval(timer);
        timer = null;
      };
      const start = () => {
        stop();
        void load();
        timer = setInterval(() => void load(), POLL_INTERVAL_MS);
      };

      start();
      const appState = AppState.addEventListener('change', (next) => {
        if (next === 'active') start();
        else stop();
      });
      return () => {
        stop();
        appState.remove();
      };
    }, [load]),
  );

  const refresh = useCallback(() => {
    setRefreshing(true);
    void load().finally(() => setRefreshing(false));
  }, [load]);

  const retry = useCallback(() => {
    setFailed(false);
    void load();
  }, [load]);

  return {
    friends,
    loading: friends === null && !failed,
    refreshing,
    error: friends === null && failed ? ERROR_MESSAGE : null,
    refresh,
    retry,
  };
}
