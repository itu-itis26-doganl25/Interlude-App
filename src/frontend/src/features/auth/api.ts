// Owner: C (Sudenaz). Typed auth API calls for the web app (WBS-2.2).

import { api, ApiError } from '../../lib/api/client';
import type { AccountRole } from '../../auth/SessionContext';

export type User = {
  id: number;
  username: string;
  email: string;
  role: AccountRole;
};

/** Roles a guest can pick on the register page; admin accounts are never self-created. */
export type SelfRegisterRole = Exclude<AccountRole, 'admin'>;

export type LoginPayload = {
  email: string;
  password: string;
};

export type RegisterPayload = {
  username: string;
  email: string;
  password: string;
  role: SelfRegisterRole;
};

/** Server-side validation errors per form field, e.g. { email: ['...'] }. */
export type FieldErrors = Record<string, string[]>;

export function login({ email, password }: LoginPayload): Promise<User> {
  // The backend field is named "username" but also accepts an e-mail address.
  // The web app logs in with e-mail only, like the mobile app.
  return api.post<User>('auth/login/', { username: email, password });
}

export function register(payload: RegisterPayload): Promise<User> {
  return api.post<User>('auth/register/', payload);
}

export async function logout(): Promise<void> {
  await api.post<void>('auth/logout/');
}

/** The logged-in user, or null for a guest. Other errors (e.g. 500) are thrown. */
export async function me(): Promise<User | null> {
  try {
    return await api.get<User>('auth/me/');
  } catch (error) {
    if (error instanceof ApiError && error.status === 401) return null;
    throw error;
  }
}

/**
 * Reads per-field validation errors from the shared error format (WBS-1.6).
 * Returns null when the response has none, so the caller shows a form-level message instead.
 */
export function getFieldErrors(error: unknown): FieldErrors | null {
  if (!(error instanceof ApiError)) return null;
  const details = error.details as { error?: { fields?: unknown } } | undefined;
  const fields = details?.error?.fields;
  if (!fields || typeof fields !== 'object') return null;
  return fields as FieldErrors;
}
