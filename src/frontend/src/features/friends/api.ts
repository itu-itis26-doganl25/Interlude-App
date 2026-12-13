// Owner: D (Kağan Temur). Friends' live listening (WBS-10.3, FR-59).

import { api } from '../../lib/api/client';
import type { PersonCard, SongCard } from '../profiles/api';

/**
 * What a friend is playing right now; null when they are not listening or
 * hide it (show_listening_now off). Private rooms never show their name.
 */
export type NowPlaying = {
  song: SongCard;
  room:
    | null
    | { visibility: 'public'; id: number; name: string }
    | { visibility: 'private' };
};

export type Friend = PersonCard & { now_playing?: NowPlaying | null };

export type FriendPage = {
  count: number;
  next: string | null;
  previous: string | null;
  results: Friend[];
};

export const friendsApi = {
  /** People you follow, with their live status. */
  list: (page = 1) => api.get<FriendPage>(`/me/friends/?page=${page}`),
};
