// Contract: B (Lara Doğan, WBS-1.5). Connected to the auth API by C (Sudenaz, WBS-2.2).

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import type { ReactNode } from 'react';
import * as authApi from '../features/auth/api';
import type { LoginPayload, User } from '../features/auth/api';

import { clearAnalyticsStorage } from '../lib/analytics/eventQueue';

export type AccountRole = 'listener' | 'musician' | 'admin';
export type Session =
  | { status: 'loading' }
  | { status: 'guest' }
  | { status: 'authenticated'; role: AccountRole; userId: string; username?: string };

type SessionContextValue = {
  session: Session;
  setSession: (next: Session) => void;
  login: (payload: LoginPayload) => Promise<void>;
  logout: () => Promise<void>;
};

const SessionContext = createContext<SessionContextValue | null>(null);

function toSession(user: User): Session {
  return {
    status: 'authenticated',
    role: user.role,
    userId: String(user.id),
    username: user.username,
  };
}

function initialSession(): Session {
  // Explicit local preview only; NEVER an authentication mechanism.
  if (import.meta.env.DEV) {
    const role = import.meta.env.VITE_DEV_PREVIEW_ROLE;
    if (role === 'listener' || role === 'musician' || role === 'admin') {
      return { status: 'authenticated', role, userId: 'preview-only' };
    }
  }
  // Unknown until GET /api/auth/me/ answers; route guards wait instead of redirecting.
  return { status: 'loading' };
}

export function SessionProvider({
  children,
  initialValue,
}: {
  children: ReactNode;
  initialValue?: Session;
}) {
  const [session, setSession] = useState<Session>(initialValue ?? initialSession);
  const needsCheck = session.status === 'loading';

  useEffect(() => {
    if (!needsCheck) return;
    let cancelled = false;
    authApi
      .me()
      .then((user) => {
        if (!cancelled) setSession(user ? toSession(user) : { status: 'guest' });
      })
      .catch(() => {
        // Server unreachable: show the app as a guest; the login page reports real errors.
        if (!cancelled) setSession({ status: 'guest' });
      });
    return () => {
      cancelled = true;
    };
  }, [needsCheck]);

  const login = useCallback(async (payload: LoginPayload) => {
    const user = await authApi.login(payload);
    setSession(toSession(user));
  }, []);

  const logout = useCallback(async () => {
    if (session.status === 'authenticated') {
      clearAnalyticsStorage(session.userId);
    }

    try {
      await authApi.logout();
    } finally {
      // Clear the local session even if the request fails.
      setSession({ status: 'guest' });
    }
  }, [session]);

  const value = useMemo(
    () => ({ session, setSession, login, logout }),
    [session, login, logout],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

export function useSession(): SessionContextValue {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useSession must be used under SessionProvider');
  return context;
}
