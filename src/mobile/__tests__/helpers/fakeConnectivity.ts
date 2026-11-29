import type { ConnectivityService } from '@/services/connectivityService';

export function createFakeConnectivity() {
  const listeners = new Set<(isOnline: boolean) => void>();
  const connectivity = {
    subscribe: jest.fn((listener: (isOnline: boolean) => void) => {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    }),
    emit: (isOnline: boolean) => listeners.forEach((listener) => listener(isOnline)),
    listenerCount: () => listeners.size,
  };
  return connectivity satisfies ConnectivityService & Record<string, unknown>;
}

export type FakeConnectivity = ReturnType<typeof createFakeConnectivity>;
