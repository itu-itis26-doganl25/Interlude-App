import * as SecureStore from 'expo-secure-store';
import type { TokenStore } from './api/tokenStore';

const KEY = 'interlude.tokens';

export function createSecureTokenStore(): TokenStore {
  return {
    async read() {
      try {
        const raw = await SecureStore.getItemAsync(KEY);
        if (raw === null) return null;
        const value = JSON.parse(raw);
        if (typeof value?.access === 'string' && typeof value?.refresh === 'string') {
          return { access: value.access, refresh: value.refresh };
        }
      } catch {
        // Unreadable (for example restored from a backup): the same as no session.
      }
      await SecureStore.deleteItemAsync(KEY).catch(() => {});
      return null;
    },
    async write(tokens) {
      await SecureStore.setItemAsync(KEY, JSON.stringify(tokens));
    },
    async clear() {
      await SecureStore.deleteItemAsync(KEY);
    },
  };
}
