// Owner: A (Şevval). Small heart-only like toggle for song rows (catalogue, search,
// albums, playlists). Same behaviour as LikeButton, without the count.

import { LIKE_PROBLEM_TEXT, useLikeToggle } from './useLikeToggle';

export function HeartIcon({ size = 16 }: { size?: number }) {
  return (
    <svg viewBox="0 0 24 24" width={size} height={size} aria-hidden="true">
      <path d="M12 20s-7-4.4-9.2-9A5 5 0 0 1 12 6a5 5 0 0 1 9.2 5c-2.2 4.6-9.2 9-9.2 9Z" />
    </svg>
  );
}

export function LikeHeart({ songId, title, liked: initialLiked, disabled = false }: {
  songId: number;
  /** Song title, for the button's label ("Like Blue"). */
  title: string;
  liked: boolean;
  disabled?: boolean;
}) {
  const { liked, busy, problem, toggle } = useLikeToggle(songId, initialLiked);
  const message = problem ? LIKE_PROBLEM_TEXT[problem] : null;

  return (
    <span className="cat-heart-wrap">
      <button
        type="button"
        className={`cat-heart${liked ? ' cat-like-on' : ''}${problem ? ' cat-heart-problem' : ''}`}
        aria-label={`${liked ? 'Unlike' : 'Like'} ${title}`}
        aria-pressed={liked}
        disabled={disabled || busy}
        onClick={toggle}
        title={disabled ? 'Drafts can’t be liked' : message ?? (liked ? 'Remove from liked songs' : 'Add to liked songs')}
      >
        <HeartIcon />
      </button>
      {message && <span className="cat-visually-hidden" role="alert">{message}</span>}
    </span>
  );
}
