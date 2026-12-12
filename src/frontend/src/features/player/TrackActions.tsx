// Owner: B (Lara Doğan). Catalogue-player integration (WBS-8.2).
// Contributor: A (Şevval). Icon buttons with hover explanations.

import { Icon } from '../../components/Icon';
import { AddToPlaylist } from '../playlists/AddToPlaylist';
import { usePlayer } from './PlayerContext';
import type { PlayerTrack } from './types';
import './player.css';

interface TrackActionsProps {
  track: PlayerTrack;
  disabled?: boolean;
  /** 'sm' in song lists, 'md' on the song page. */
  size?: 'sm' | 'md';
}

export function TrackActions({
  track,
  disabled = false,
  size = 'sm',
}: TrackActionsProps) {
  const player = usePlayer();
  const button = `round-button${size === 'sm' ? ' round-button-sm' : ''}`;
  const draftNote = 'Drafts can’t be played until published';

  return (
    <div className="track-actions">
      <button
        type="button"
        className={`${button} round-button-play`}
        disabled={disabled}
        aria-label={`Play ${track.title}`}
        data-tooltip={disabled ? draftNote : 'Play'}
        onClick={() => player.playTracks([track])}
      >
        <Icon name="play" className="icon-filled" />
      </button>

      <button
        type="button"
        className={button}
        disabled={disabled}
        aria-label={`Add ${track.title} to queue`}
        data-tooltip={disabled ? draftNote : 'Queue'}
        onClick={() => player.enqueue([track])}
      >
        <Icon name="queue" />
      </button>

      <AddToPlaylist
        songId={track.id}
        disabled={disabled}
        className={button}
        icon={<Icon name="playlist-add" />}
        tooltip={disabled ? draftNote : 'Add to playlist'}
      />
    </div>
  );
}
