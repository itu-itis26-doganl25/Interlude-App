// WBS-4.4: typed calls for the Follow API (WBS-4.3).

import { api } from '../../lib/api/client';
import type { PersonCard } from './api';

/** Answer of follow / unfollow: the new state and the followed person's follower count. */
export type FollowState = { is_following: boolean; follower_count: number };

export type PeoplePage = {
  count: number;
  next: string | null;
  previous: string | null;
  results: PersonCard[];
};

const followPath = (userId: number) => `profiles/${userId}/follow/`;

export function followUser(userId: number): Promise<FollowState> {
  return api.post<FollowState>(followPath(userId));
}

export function unfollowUser(userId: number): Promise<FollowState> {
  return api.delete<FollowState>(followPath(userId));
}

export function getFollowers(userId: string, page = 1): Promise<PeoplePage> {
  return api.get<PeoplePage>(`profiles/${encodeURIComponent(userId)}/followers/`, { query: { page } });
}

/** `pageSize` is optional: the server's default is 20. */
export function getFollowing(userId: string, page = 1, pageSize?: number): Promise<PeoplePage> {
  return api.get<PeoplePage>(`profiles/${encodeURIComponent(userId)}/following/`, {
    query: pageSize ? { page, page_size: pageSize } : { page },
  });
}

/** People the signed-in user follows who follow them back. */
export function getFriends(page = 1): Promise<PeoplePage> {
  return api.get<PeoplePage>('me/friends/', { query: { page } });
}
