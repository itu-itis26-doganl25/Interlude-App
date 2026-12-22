// Owner: C (Sudenaz). Account settings calls for the web app (WBS-4.6, FR-63).
// Backend: /api/me/privacy/ and /api/auth/{me,email,password}/.

import { api } from '../../lib/api/client';
import type { User } from '../auth/api';

/** GET/PATCH /api/me/privacy/. It also has autoplay and data_saver, which the web does not use. */
export type Settings = {
  show_listening_now: boolean;
  show_recently_played: boolean;
};

export function getSettings(): Promise<Settings> {
  return api.get<Settings>('me/privacy/');
}

/** Saves only the fields given; answers with all of them. */
export function updateSettings(changes: Partial<Settings>): Promise<Settings> {
  return api.patch<Settings>('me/privacy/', changes);
}

/** The signed-in account, with the e-mail address. */
export function getAccount(): Promise<User> {
  return api.get<User>('auth/me/');
}

export function changeEmail(email: string, password: string): Promise<User> {
  return api.post<User>('auth/email/', { email, password });
}

/** The web keeps its session; other devices are signed out. */
export async function changePassword(currentPassword: string, newPassword: string): Promise<void> {
  await api.post<void>('auth/password/', {
    current_password: currentPassword,
    new_password: newPassword,
  });
}

/** Deletes the account for good; the server also ends the session. */
export async function deleteAccount(password: string): Promise<void> {
  await api.delete<void>('auth/me/', { data: { password } });
}