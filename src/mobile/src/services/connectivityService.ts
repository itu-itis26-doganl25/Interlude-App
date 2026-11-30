import * as Network from 'expo-network';

export interface ConnectivityService {
  /** Calls the listener with the current state first, then on every change. */
  subscribe(listener: (isOnline: boolean) => void): () => void;
}

/** The fields are optional; only an explicit `false` counts as offline. */
const isOnline = (state: Network.NetworkState) =>
  state.isConnected !== false && state.isInternetReachable !== false;

export function createConnectivityService(): ConnectivityService {
  return {
    subscribe(listener) {
      let active = true;
      let last: boolean | null = null;
      let hasEvent = false;

      const emit = (state: Network.NetworkState) => {
        if (!active) return;
        const online = isOnline(state);
        if (online === last) return;
        last = online;
        listener(online);
      };

      const subscription = Network.addNetworkStateListener((state) => {
        hasEvent = true;
        emit(state);
      });

      Network.getNetworkStateAsync()
        .then((state) => {
          // An event that arrived meanwhile is newer than this answer.
          if (!hasEvent) emit(state);
        })
        .catch(() => {
          // The next change event still tells us the state.
        });

      return () => {
        active = false;
        subscription.remove();
      };
    },
  };
}
