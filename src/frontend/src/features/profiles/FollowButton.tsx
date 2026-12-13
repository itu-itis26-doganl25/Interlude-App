// WBS-4.4: follow / unfollow with an optimistic update (FR-45, FR-46).

import { useState } from 'react';
import { followUser, unfollowUser } from './followApi';
import './follow.css';

type Props = {
  userId: number;
  /** Used in the accessible name, so buttons in a list can be told apart. */
  name: string;
  following: boolean;
  /** Called on every change, including a rollback; the count is only known from the server. */
  onChange?: (following: boolean, followerCount?: number) => void;
};

export function FollowButton({ userId, name, following: initial, onChange }: Props) {
  const [following, setFollowing] = useState(initial);
  const [pending, setPending] = useState(false);
  const [failed, setFailed] = useState(false);

  async function toggle() {
    const next = !following;
    setFollowing(next);
    setPending(true);
    setFailed(false);
    onChange?.(next, undefined);
    try {
      const state = await (next ? followUser(userId) : unfollowUser(userId));
      setFollowing(state.is_following);
      onChange?.(state.is_following, state.follower_count);
    } catch {
      setFollowing(!next);
      setFailed(true);
      onChange?.(!next, undefined);
    } finally {
      setPending(false);
    }
  }

  return (
    <span className="follow">
      <button type="button" disabled={pending} onClick={toggle}
        aria-label={`${following ? 'Unfollow' : 'Follow'} ${name}`}
        className={`button follow-button ${following ? 'button-ghost' : 'button-primary'}`}>
        {following ? 'Following' : 'Follow'}
      </button>
      {failed && <span className="follow-error" role="alert">Couldn't update follow. Try again.</span>}
    </span>
  );
}
