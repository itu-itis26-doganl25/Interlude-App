import { useEffect, useRef } from 'react';
import { AppState } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import { connectivityService, listeningOutbox, type ConnectivityService } from '@/services';

/** Decides when waiting listening reports are sent, and when they are deleted. */
export function useListeningSync({
  connectivity = connectivityService,
}: { connectivity?: ConnectivityService } = {}) {
  const { status, user, signedOut } = useAuth();
  const userId = user?.id;

  useEffect(() => {
    if (status === 'authenticated') void listeningOutbox.start(userId);
  }, [status, userId]);

  // Only a chosen sign-out deletes. After an expiry the reports wait, and start()
  // drops them if somebody else signs in.
  useEffect(() => {
    if (signedOut) void listeningOutbox.reset();
  }, [signedOut]);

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
