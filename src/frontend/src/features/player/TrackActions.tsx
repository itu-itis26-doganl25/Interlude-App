// Owner: B (Lara Doğan). Catalogue-player integration (WBS-8.2).
// Contributor: A (Şevval). Icon buttons with hover explanations.

import { Icon } from '../../components/Icon';
import { AddToPlaylist } from '../playlists/AddToPlaylist';
import { usePersonalPlayback } from './usePersonalPlayback';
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
  const { player, currentId } = usePersonalPlayback();
  const current = currentId === track.id;
  const playing = current && player.status === 'playing';
  const loading = current && player.status === 'loading';
  const playLabel = playing ? 'Pause' : 'Play';
  const button = `round-button${size === 'sm' ? ' round-button-sm' : ''}`;
  const draftNote = 'Drafts can’t be played until published';

  const playButton = (
    <button
        type="button"
        className={`${button} round-button-play`}
        disabled={disabled || loading}
        aria-busy={loading || undefined}
        aria-label={`${playLabel} ${track.title}`}
        data-tooltip={disabled ? draftNote : loading ? 'Loading…' : playLabel}
        onClick={() => {
          if (playing) player.pause();
          else if (current) player.play();
          else player.playTracks([track]);
        }}
      >
        <Icon name={playing ? "pause" : "play"} className={`icon-filled${playing ? " track-action-pause" : ""}`} />
      </button>
  );
  const queueButton = (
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
  );

  return (
    <div className={`track-actions${size === 'md' ? ' track-actions-centered' : ''}`}>
      {size === 'md' ? queueButton : playButton}
      {size === 'md' ? playButton : queueButton}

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
