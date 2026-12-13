// Owner: A (Şevval). Like button for a song (WBS-7.2, using the Like API from WBS-5.2).

import { Link } from 'react-router-dom';
import { paths } from '../../app/paths';
import { HeartIcon } from './LikeHeart';
import { LIKE_PROBLEM_TEXT, useLikeToggle } from './useLikeToggle';

/** Shows the like count and toggles the user's like (the big button on the track page). */
export function LikeButton({ songId, liked: initialLiked, count: initialCount, disabled = false }: {
  songId: number;
  liked: boolean;
  count: number;
  disabled?: boolean;
}) {
  const { liked, count, busy, problem, toggle } = useLikeToggle(songId, initialLiked, initialCount);

  return (
    <div className="cat-like">
      <button type="button" className={`round-button cat-like-icon${liked ? ' cat-like-on' : ''}`}
        aria-pressed={liked} disabled={disabled || busy} onClick={toggle}
        data-tooltip={disabled ? 'Drafts can’t be liked'
          : liked ? 'Liked' : 'Like'}>
        <HeartIcon size={20} />
        <span className="cat-visually-hidden">{liked ? 'Liked' : 'Like'}</span>
      </button>
      <span className="cat-muted" aria-live="polite">
        {count} {count === 1 ? 'like' : 'likes'}
      </span>
      {problem && (
        <p className="cat-like-problem" role="alert">
          {problem === 'sign-in'
            ? <><Link to={paths.login}>Sign in</Link> to like songs.</>
            : LIKE_PROBLEM_TEXT[problem]}
        </p>
      )}
    </div>
  );
}
