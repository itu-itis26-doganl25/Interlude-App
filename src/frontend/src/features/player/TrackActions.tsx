// Owner: B (Lara Doğan). Catalogue-player integration (WBS-8.2).

import { AddToPlaylist } from '../playlists/AddToPlaylist';
import { usePlayer } from './PlayerContext';
import type { PlayerTrack } from './types';
import './player.css';

interface TrackActionsProps {
  track: PlayerTrack;
  disabled?: boolean;
}

export function TrackActions({
  track,
  disabled = false,
}: TrackActionsProps) {
  const player = usePlayer();

  return (
    <div className="track-actions">
      <button
        type="button"
        className="player-control-button"
        disabled={disabled}
        aria-label={`Play ${track.title}`}
        onClick={() => player.playTracks([track])}
      >
        Play
      </button>

      <button
        type="button"
        className="player-control-button"
        disabled={disabled}
        aria-label={`Add ${track.title} to queue`}
        onClick={() => player.enqueue([track])}
      >
        Add to queue
      </button>

      <AddToPlaylist
        songId={track.id}
        disabled={disabled}
      />
    </div>
  );
}
