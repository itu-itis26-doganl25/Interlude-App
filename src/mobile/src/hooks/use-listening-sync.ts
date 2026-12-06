import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { connectivityService, listeningOutbox, type ConnectivityService } from '@/services';

/** Decides when waiting listening reports are sent, and when they are deleted. */
export function useListeningSync({
  connectivity = connectivityService,
}: { connectivity?: ConnectivityService } = {}) {
  const { status, user } = useAuth();
  const userId = user?.id;
  const previousStatus = useRef(status);

  useEffect(() => {
    const before = previousStatus.current;
    previousStatus.current = status;
    if (status === 'authenticated') {
      void listeningOutbox.start(userId);
    } else if (status === 'unauthenticated' && before === 'authenticated') {
      // Only a real sign-out; starting without a session keeps the reports.
      void listeningOutbox.reset();
    }
  }, [status, userId]);

  useEffect(() => {
    if (status !== 'authenticated') return;
    const unsubscribe = connectivity.subscribe((isOnline) => {
      if (isOnline) void listeningOutbox.flush();
    });
    const appState = AppState.addEventListener('change', (next) => {
      if (next === 'active') void listeningOutbox.flush();
    });
    return () => {
      unsubscribe();
      appState.remove();
    };
  }, [status, connectivity]);
}
