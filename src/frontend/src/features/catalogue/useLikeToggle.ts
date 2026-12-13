// Owner: A (Şevval). Shared like/unlike logic for LikeButton and LikeHeart (WBS-5.2).

import { useState } from 'react';
import { ApiError } from '../../lib/api/client';
import { catalogueApi } from './api';

export type LikeProblem = 'sign-in' | 'not-published' | 'failed';

export const LIKE_PROBLEM_TEXT: Record<LikeProblem, string> = {
  'sign-in': 'Sign in to like songs.',
  'not-published': 'Only published songs can be liked.',
  failed: 'Couldn’t update your like. Please try again.',
};

/**
 * Toggles the user's like on a song. The state changes at once (optimistic)
 * and the server's answer then sets the real count; if the request fails,
 * it goes back to how it was and `problem` says why.
 */
export function useLikeToggle(songId: number, initialLiked: boolean, initialCount = 0) {
  const [liked, setLiked] = useState(initialLiked);
  const [count, setCount] = useState(initialCount);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<LikeProblem | null>(null);

  async function toggle() {
    if (busy) return;
    const before = { liked, count };
    setBusy(true);
    setProblem(null);
    setLiked(!liked);
    setCount(count + (liked ? -1 : 1));
    try {
      const result = liked ? await catalogueApi.unlike(songId) : await catalogueApi.like(songId);
      setLiked(result.liked);
      setCount(result.like_count);
    } catch (err) {
      setLiked(before.liked);
      setCount(before.count);
      setProblem(
        err instanceof ApiError && (err.status === 401 || err.status === 403) ? 'sign-in'
          : err instanceof ApiError && err.status === 400 ? 'not-published'
            : 'failed',
      );
    } finally {
      setBusy(false);
    }
  }

  return { liked, count, busy, problem, toggle };
}
