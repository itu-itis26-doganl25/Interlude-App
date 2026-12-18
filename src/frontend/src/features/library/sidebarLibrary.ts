// What the sidebar lists under "Library": the playlists My library last loaded.
// The sidebar makes no request of its own; My library publishes here when it loads.
// The sidebar keeps a copy per user in localStorage, so it survives a reload.

import type { Playlist } from '../playlists/api';

export type SidebarPlaylist = Pick<Playlist, 'id' | 'name' | 'cover_url'>;

type Listener = (playlists: SidebarPlaylist[]) => void;
const listeners = new Set<Listener>();

export function publishLibraryPlaylists(playlists: readonly Playlist[]) {
  const slim = playlists.map(({ id, name, cover_url }) => ({ id, name, cover_url }));
  listeners.forEach((listener) => listener(slim));
}

export function subscribeLibraryPlaylists(listener: Listener) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

const storageKey = (userId: string) => `interlude:sidebar-library:${userId}`;

export function loadSidebarPlaylists(userId: string): SidebarPlaylist[] {
  try {
    const raw = window.localStorage.getItem(storageKey(userId));
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as SidebarPlaylist[]) : [];
  } catch {
    return [];
  }
}

export function saveSidebarPlaylists(userId: string, playlists: SidebarPlaylist[]) {
  try {
    window.localStorage.setItem(storageKey(userId), JSON.stringify(playlists));
  } catch {
    /* storage full or blocked: the sidebar just shows less */
  }
}
