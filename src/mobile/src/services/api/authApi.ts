import { AuthError, type AuthService } from '../authService';
import type { KeyValueStorage } from '../storageService';
import type { User } from '@/types/models';
import { toUser, type UserDto } from './adapters';
import { ApiError } from './errors';
import type { HttpClient } from './httpClient';
import type { Tokens, TokenStore } from './tokenStore';

/** The last known user, so that the app opens signed in without a connection. */
export const USER_KEY = 'interlude.user';

function toAuthError(error: unknown): AuthError {
  if (error instanceof ApiError) {
    if (error.code === 'config') return new AuthError('UNKNOWN', error.message);
    if (error.status === null) {
      return new AuthError('NETWORK', 'Could not reach the server. Check your connection.');
    }
  }
  return new AuthError('UNKNOWN', 'Something went wrong. Please try again.');
}

function toSignUpError(error: unknown): AuthError {
  if (error instanceof ApiError && error.status === 400 && error.fields) {
    if (/already exists/i.test(String(error.fields.email ?? ''))) {
      return new AuthError('EMAIL_TAKEN', 'An account with this email already exists.');
    }
    return new AuthError('VALIDATION', Object.values(error.fields).flat().join(' '));
  }
  return toAuthError(error);
}

export function createApiAuthService({
  http,
  tokens,
  storage,
}: {
  http: HttpClient;
  tokens: TokenStore;
  storage: KeyValueStorage;
}): AuthService {
  const expiredListeners = new Set<() => void>();

  // The stored user is only a convenience, so a failing device store is not an error.
  const rememberUser = (user: User) =>
    storage.setItem(USER_KEY, JSON.stringify(user)).catch(() => {});
  const forgetUser = () => storage.removeItem(USER_KEY).catch(() => {});
  const storedUser = async (): Promise<User | null> => {
    try {
      return JSON.parse((await storage.getItem(USER_KEY)) ?? 'null');
    } catch {
      return null;
    }
  };

  const clearSession = async () => {
    await tokens.clear();
    await forgetUser();
  };

  http.onSessionExpired(() => {
    void forgetUser();
    expiredListeners.forEach((listener) => listener());
  });

  const service: AuthService = {
    async login({ email, password }) {
      try {
        const answer = await http.request<Tokens & { user: UserDto }>('auth/token/', {
          method: 'POST',
          body: { username: email.trim(), password },
          auth: false,
        });
        const user = toUser(answer.user);
        await tokens.write({ access: answer.access, refresh: answer.refresh });
        await rememberUser(user);
        return { user, accessToken: answer.access };
      } catch (error) {
        if (error instanceof ApiError && error.status === 401) {
          throw new AuthError('INVALID_CREDENTIALS', 'Incorrect email or password.');
        }
        throw toAuthError(error);
      }
    },

    async signUp({ email, password, displayName, role }) {
      try {
        await http.request('auth/register/', {
          method: 'POST',
          body: { email: email.trim(), password, role, display_name: displayName },
          auth: false,
        });
      } catch (error) {
        throw toSignUpError(error);
      }
      // Registering returns no tokens.
      return service.login({ email, password });
    },

    async logout() {
      const current = await tokens.read();
      if (current) {
        // Best effort: signing out must also work offline.
        await http
          .request('auth/token/logout/', {
            method: 'POST',
            body: { refresh: current.refresh },
            auth: false,
          })
          .catch(() => {});
      }
      await clearSession();
    },

    async restoreSession() {
      const stored = await tokens.read();
      if (!stored) return null;
      try {
        const user = toUser(await http.request<UserDto>('auth/me/'));
        await rememberUser(user);
        return { user, accessToken: (await tokens.read())?.access ?? stored.access };
      } catch (error) {
        const current = await tokens.read();
        if (!current) return null;
        if (error instanceof ApiError && error.status === 401) {
          await clearSession();
          return null;
        }
        // Offline or a server problem: stay signed in.
        const user = await storedUser();
        return user ? { user, accessToken: current.access } : null;
      }
    },

    async deleteAccount(password) {
      try {
        await http.request('auth/me/', { method: 'DELETE', body: { password } });
      } catch (error) {
        if (error instanceof ApiError && error.fields?.password) {
          throw new AuthError('INVALID_CREDENTIALS', 'Incorrect password.');
        }
        throw toAuthError(error);
      }
      await clearSession();
    },

    onSessionExpired(listener) {
      expiredListeners.add(listener);
      return () => {
        expiredListeners.delete(listener);
      };
    },
  };

  return service;
}
