// Owner: A (Şevval). Like button for a song (WBS-7.2, using the Like API from WBS-5.2).

import { useState } from 'react';
import { Link } from 'react-router-dom';
import { paths } from '../../app/paths';
import { ApiError } from '../../lib/api/client';
import { catalogueApi } from './api';

type Problem = 'sign-in' | 'not-published' | 'failed';

/**
 * Shows the like count and toggles the user's like. The heart changes at once
 * (optimistic) and the server's answer then sets the real count; if the
 * request fails, the button goes back to how it was.
 */
export function LikeButton({ songId, liked: initialLiked, count: initialCount, disabled = false }: {
  songId: number;
  liked: boolean;
  count: number;
  disabled?: boolean;
}) {
  const [liked, setLiked] = useState(initialLiked);
  const [count, setCount] = useState(initialCount);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<Problem | null>(null);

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

  return (
    <div className="cat-like">
      <button type="button" className={`cat-like-button${liked ? ' cat-like-on' : ''}`}
        aria-pressed={liked} disabled={disabled || busy} onClick={toggle}
        title={disabled ? 'Drafts can’t be liked' : undefined}>
        <svg viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
          <path d="M12 20s-7-4.4-9.2-9A5 5 0 0 1 12 6a5 5 0 0 1 9.2 5c-2.2 4.6-9.2 9-9.2 9Z" />
        </svg>
        {liked ? 'Liked' : 'Like'}
      </button>
      <span className="cat-muted" aria-live="polite">
        {count} {count === 1 ? 'like' : 'likes'}
      </span>
      {problem && (
        <p className="cat-like-problem" role="alert">
          {problem === 'sign-in' && <><Link to={paths.login}>Sign in</Link> to like songs.</>}
          {problem === 'not-published' && 'Only published songs can be liked.'}
          {problem === 'failed' && 'Couldn’t update your like. Please try again.'}
        </p>
      )}
    </div>
  );
}
