// Owner: B (Lara Doğan). Playback controls (WBS-8.2).

import { Icon } from '../../components/Icon';
import { AddToPlaylist } from '../playlists/AddToPlaylist';
import { RoomPlayerControls } from '../rooms/RoomPlayerControls';
import { useRoomPlayback } from '../rooms/roomPlayback';
import { usePlayer } from './PlayerContext';
import { ResumePlayback } from './ResumePlayback';
import './player.css';

function formatTime(seconds: number): string {
  const safe = Number.isFinite(seconds)
    ? Math.max(0, Math.floor(seconds))
    : 0;

  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

export function PlayerControls() {
  const player = usePlayer();
  // In a listening room the bar follows the room instead (WBS-8.2 room mode).
  const room = useRoomPlayback();
  const {
    track,
    queue,
    status,
    duration,
    position,
    volume,
    muted,
    error,
  } = player;

  if (room) return <RoomPlayerControls room={room} />;

  if (!track) {
    return (
      <>
        <span className="player-art" aria-hidden="true">
          <Icon name="disc" />
        </span>

        <div className="player-message">
          <strong>Nothing playing yet</strong>
          <span>Choose a track to start listening.</span>
        </div>

        {player.userId && (
          <ResumePlayback
            key={player.userId}
            userId={player.userId}
          />
        )}

        <span className="player-label">PLAYER</span>
      </>
    );
  }

  return (
    <div className="player-controls">

      <div className="player-track-info">
        <span className="player-art" aria-hidden="true">
          <Icon name="disc" />
        </span>

        <div className="player-message">
          <strong>{track.title}</strong>
          <span>{track.artist.username}</span>
        </div>
      </div>

      <div className="player-transport">

        <div className="player-transport-buttons">

          <button
            type="button"
            className="player-control-button player-transport-icon"
            aria-label="Previous track"
            title="Previous track"
            disabled={queue.index <= 0}
            onClick={player.previous}
          >
            <Icon name="skip-previous" />
          </button>

          <button
            type="button"
            className="player-control-button player-play-button player-transport-icon"
            aria-label={status === 'playing' ? 'Pause' : 'Play'}
            aria-busy={status === 'loading'}
            title={status === 'loading' ? 'Loading...' : status === 'playing' ? 'Pause' : 'Play'}
            disabled={status === 'loading'}
            onClick={
              status === 'playing'
                ? player.pause
                : player.play
            }
          >
            <Icon name={status === 'playing' ? 'pause' : status === 'loading' ? 'refresh' : 'play'} />
          </button>

          <button
            type="button"
            className="player-control-button player-transport-icon"
            aria-label="Next track"
            title="Next track"
            disabled={queue.index >= queue.tracks.length - 1}
            onClick={player.next}
          >
            <Icon name="skip-next" />
          </button>

        </div>

        <div className="player-progress">
          <span>{formatTime(position)}</span>

          <input
            type="range"
            aria-label="Playback position"
            min={0}
            max={duration || 1}
            step={0.1}
            value={Math.min(position, duration || 1)}
            disabled={
              duration <= 0 ||
              status === 'loading' ||
              status === 'error'
            }
            onChange={(event) =>
              player.seek(Number(event.target.value))
            }
          />

          <span>{formatTime(duration)}</span>
        </div>

      </div>

      <div className="player-extras">
        <button
          type="button"
          className="player-control-button"
          onClick={player.toggleMute}
          aria-label={muted ? 'Unmute' : 'Mute'}
        >
          {muted ? 'Unmute' : 'Mute'}
        </button>

        <input
          type="range"
          aria-label="Volume"
          min={0}
          max={1}
          step={0.01}
          value={volume}
          onChange={(event) =>
            player.setVolume(Number(event.target.value))
          }
        />

        <AddToPlaylist key={track.id} songId={track.id} />
      </div>

      {error && (
        <div className="player-feedback" role="alert">
          <span>{error}</span>

          {status === 'error' && (
            <button
              type="button"
              className="player-control-button"
              onClick={player.retry}
            >
              Retry playback
            </button>
          )}
        </div>
      )}

      <details className="player-queue">
        <summary>Queue ({queue.tracks.length})</summary>

        <ol>
          {queue.tracks.map((item, index) => (
            <li
              key={`${item.id}-${index}`}
              aria-current={
                index === queue.index ? 'true' : undefined
              }
            >
              <span>
                {item.title}
                {index === queue.index && ' · Current track'}
              </span>

              {index !== queue.index && (
                <button
                  type="button"
                  className="player-control-button"
                  aria-label={`Remove queue item ${index + 1}`}
                  onClick={() => player.remove(index)}
                >
                  Remove
                </button>
              )}
            </li>
          ))}
        </ol>
      </details>

    </div>
  );
}
