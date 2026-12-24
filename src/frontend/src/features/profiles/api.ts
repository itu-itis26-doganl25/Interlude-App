// Owner: C (Sudenaz). Typed profile API calls for the web app (WBS-4.2).

import { api, apiRequest, ApiError } from '../../lib/api/client';
import type { AccountRole } from '../../auth/SessionContext';

/** How a person is shown anywhere (PersonSerializer); never the e-mail. */
export type Person = {
  id: number;
  username: string;
  display_name: string;
  avatar_url: string | null;
  role: AccountRole;
};

/** A person in a list, with whether the viewer follows them. */
export type PersonCard = Person & { is_following: boolean };

export type SongCard = {
  id: number;
  title: string;
  artist: Person;
  album: { id: number; title: string } | null;
  cover: string | null;
  duration_seconds: number | null;
};

/** `is_liked`: whether the viewer likes the song (the heart on its row). */
export type PopularSong = SongCard & { play_count: number; is_liked?: boolean };

export type AlbumCard = {
  id: number;
  title: string;
  cover: string | null;
  release_date: string | null;
};

export type ProfileLink = { label: string; url: string };

type ProfileBase = {
  user: Person;
  bio: string;
  links: ProfileLink[];
  is_me: boolean;
  follower_count: number;
  following_count: number;
  is_following: boolean;
};

export type ListenerProfile = ProfileBase & {
  recently_played: SongCard[];
  followed_artists: PersonCard[];
};

export type MusicianProfile = ProfileBase & {
  popular_songs: PopularSong[];
  albums: AlbumCard[];
};

export type Profile = ListenerProfile | MusicianProfile;

export function isMusicianProfile(profile: Profile): profile is MusicianProfile {
  return 'popular_songs' in profile;
}

export type ProfileUpdate = {
  display_name?: string;
  bio?: string;
  links?: ProfileLink[];
  avatar?: File;
  remove_avatar?: boolean;
};

/** The signed-in account, as PATCH /profiles/me/ returns it. */
export type Account = Person & { email: string; created_at: string };

const MY_PROFILE_CHANGED = 'interlude:my-profile-changed';

/** Tells listeners (the sidebar's account card) that the signed-in user's profile was saved. */
export function notifyMyProfileChanged(): void {
  window.dispatchEvent(new Event(MY_PROFILE_CHANGED));
}

/** Calls `listener` whenever the signed-in user's profile is saved; returns the unsubscribe. */
export function onMyProfileChanged(listener: () => void): () => void {
  window.addEventListener(MY_PROFILE_CHANGED, listener);
  return () => window.removeEventListener(MY_PROFILE_CHANGED, listener);
}

export function getMyProfile(): Promise<Profile> {
  return api.get<Profile>('profiles/me/');
}

/** A user's public profile, or null when it does not exist or was deactivated. */
export async function getProfile(id: string | number): Promise<Profile | null> {
  try {
    return await api.get<Profile>(`profiles/${encodeURIComponent(String(id))}/`);
  } catch (error) {
    if (error instanceof ApiError && error.status === 404) return null;
    throw error;
  }
}

/** JSON normally; a multipart form when a new picture is attached. */
export async function updateMyProfile(changes: ProfileUpdate): Promise<Account> {
  const account = await sendProfileUpdate(changes);
  notifyMyProfileChanged();
  return account;
}

function sendProfileUpdate(changes: ProfileUpdate): Promise<Account> {
  if (!changes.avatar) return api.patch<Account>('profiles/me/', changes);

  const form = new FormData();
  for (const [key, value] of Object.entries(changes)) {
    if (value === undefined) continue;
    if (key === 'links') form.append(key, JSON.stringify(value));
    else if (value instanceof File) form.append(key, value);
    else form.append(key, String(value));
  }
  return apiRequest<Account>('profiles/me/', { method: 'PATCH', body: form });
}
