// Contributor: A (Şevval). Like heart for the song in the player bar (WBS-5.2, WBS-8.2).

import { useEffect, useState } from 'react';

import { catalogueApi } from '../catalogue/api';
import { HeartIcon } from '../catalogue/LikeHeart';
import { LIKE_PROBLEM_TEXT, useLikeToggle } from '../catalogue/useLikeToggle';
import type { PlayerTrack } from './types';

/**
 * Rendered with key={track.id}, so each song starts fresh. Tracks from the
 * catalogue carry is_liked; for any other track the song is looked up first.
 */
export function PlayerLike({ track }: { track: PlayerTrack }) {
  const [known, setKnown] = useState<boolean | null>(
    typeof track.is_liked === 'boolean' ? track.is_liked : null,
  );

  useEffect(() => {
    if (known !== null) return;
    let active = true;

    catalogueApi.song(track.id)
      .then((song) => {
        if (active) setKnown(song.is_liked);
      })
      .catch(() => {
        // Not liked as far as we know; pressing the heart still works.
        if (active) setKnown(false);
      });

    return () => {
      active = false;
    };
  }, [known, track.id]);

  if (known === null) return null;

  return <LikeToggle songId={track.id} title={track.title} liked={known} />;
}

function LikeToggle({ songId, title, liked: initialLiked }: {
  songId: number;
  title: string;
  liked: boolean;
}) {
  const { liked, busy, problem, toggle } = useLikeToggle(songId, initialLiked);
  const message = problem ? LIKE_PROBLEM_TEXT[problem] : null;

  return (
    <>
      <button
        type="button"
        className={`player-icon-button player-like-button${liked ? ' player-like-on' : ''}`}
        aria-label={`${liked ? 'Unlike' : 'Like'} ${title}`}
        aria-pressed={liked}
        disabled={busy}
        onClick={toggle}
        data-tooltip={message ?? (liked ? 'Remove from Liked songs' : 'Add to Liked songs')}
      >
        <HeartIcon size={18} />
      </button>
      {message && <span className="player-visually-hidden" role="alert">{message}</span>}
    </>
  );
}
