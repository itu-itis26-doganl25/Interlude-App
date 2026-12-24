// Owner: B (Lara Doğan). Playback controls (WBS-8.2).

import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { links } from '../../app/paths';
import { Icon } from '../../components/Icon';
import { useAudioOutputWaiting } from '../../lib/audio/tabAudioOutput';
import { AddToPlaylist } from '../playlists/AddToPlaylist';
import { RoomPlayerControls } from '../rooms/RoomPlayerControls';
import { useRoomPlayback } from '../rooms/roomPlayback';
import { usePlayer } from './PlayerContext';
import { PlayerLike } from './PlayerLike';
import { MiniPlayerProgress, MiniPlayerTrack } from './MiniPlayer';
import { PlayerQueue } from './PlayerQueue';
import { ResumePlayback } from './ResumePlayback';
import { VolumeControl } from './VolumeControl';
import type { RepeatMode } from '../../lib/analytics/playbackRecovery';
import './player.css';
import { coverPlaceholderClass } from '../rooms/gradientCut';

function formatTime(seconds: number): string {
  const safe = Number.isFinite(seconds)
    ? Math.max(0, Math.floor(seconds))
    : 0;

  return `${Math.floor(safe / 60)}:${String(safe % 60).padStart(2, '0')}`;
}

/** How far a range input is filled, for the acid fill drawn in player.css. */
function fill(value: number, max: number): CSSProperties {
  const share = max > 0 ? Math.min(1, Math.max(0, value / max)) : 0;
  return { '--fill': `${share * 100}%` } as CSSProperties;
}

// Spotify-style cycle: off → repeat the queue → repeat this song → off.
const nextRepeat: Record<RepeatMode, RepeatMode> = {
  off: 'all',
  all: 'one',
  one: 'off',
};

const repeatLabel: Record<RepeatMode, string> = {
  off: 'Repeat queue',
  all: 'Repeat this song',
  one: 'Turn off repeat',
};

export function PlayerControls({ onExpand }: { onExpand?: () => void }) {
  const player = usePlayer();
  // In a listening room the bar follows the room instead (WBS-8.2 room mode).
  const room = useRoomPlayback();
  const waitingForAudio = useAudioOutputWaiting();
  const {
    track,
    queue,
    status,
    duration,
    position,
    volume,
    muted,
    error,
    repeat,
    shuffle,
  } = player;

  // With repeat on, Next and Previous go round the ends of the queue.
  const wraps = repeat === 'all' && queue.tracks.length > 1;
  const canGoBack = wraps || queue.index > 0;
  const canGoForward = wraps || queue.index < queue.tracks.length - 1;

  if (room) return <RoomPlayerControls room={room} onExpand={onExpand} />;

  if (!track) {
    return (
      // Idle: the bar hides (player.css) unless there is a session to resume.
      <div className="player-idle">
        <div className="player-message sr-only">
          <strong>Nothing playing yet</strong>
          <span>Choose a track to start listening.</span>
        </div>

        {player.userId && (
          <ResumePlayback
            key={player.userId}
            userId={player.userId}
          />
        )}
      </div>
    );
  }

  const artwork = (
    <span className={`player-art${track.cover ? '' : ` ${coverPlaceholderClass(track.id)}`}`} aria-hidden="true">
      {track.cover
        ? <img key={track.cover} src={track.cover} alt="" onError={(event) => event.currentTarget.remove()} />
        : <Icon name="disc" />}
    </span>
  );

  const playButton = (
    <button
      type="button"
      className="round-button round-button-play player-play-button"
      aria-label={status === 'playing' ? 'Pause' : 'Play'}
      aria-busy={status === 'loading' || undefined}
      disabled={status === 'loading'}
      onClick={
        status === 'playing'
          ? player.pause
          : player.play
      }
    >
      <Icon
        name={status === 'playing' ? 'pause' : 'play'}
        className={`icon-filled${status === 'playing' ? ' track-action-pause' : ''}`}
      />
    </button>
  );

  const nextButton = (
    <button
      type="button"
      className="player-icon-button"
      aria-label="Next track"
      data-tooltip={onExpand ? undefined : 'Next'}
      disabled={!canGoForward}
      onClick={player.next}
    >
      <Icon name="skip-next" className="icon-filled" />
    </button>
  );

  return (
    <div className={`player-controls${onExpand ? ' player-controls-compact player-controls-personal-compact' : ''}`}>
      <div className={`player-track-info${onExpand ? ' player-mini-row' : ''}`}>
        {onExpand ? (
          <MiniPlayerTrack artwork={artwork} title={track.title}
            subtitle={waitingForAudio ? 'Audio is playing in another tab' : track.artist.username}
            onExpand={onExpand} />
        ) : (
          <>
            {artwork}
            <div className="player-message">
              <strong>
                <Link className="player-link" to={links.track(String(track.id))} title={track.title}>
                  {track.title}
                </Link>
              </strong>
              <span>
                {waitingForAudio ? 'Audio is playing in another tab' : (
                  <Link className="player-link" to={links.musician(String(track.artist.id))}>
                    {track.artist.username}
                  </Link>
                )}
              </span>
            </div>
          </>
        )}
        {/* One heart stays mounted while the player expands and minimizes. */}
        <PlayerLike key={track.id} track={track} />
      </div>

      {onExpand ? (
        <div className="player-mini-transport">
          <div className="player-mini-timeline">
            <div className="player-mini-times"><span>{formatTime(position)}</span><span>{formatTime(duration)}</span></div>
            <MiniPlayerProgress position={position} duration={duration} />
          </div>
          {playButton}
          {nextButton}
        </div>
      ) : (
        <div className="player-transport">

          <div className="player-transport-buttons">

            <button
              type="button"
              className="player-icon-button player-repeat-button player-shuffle-button"
              aria-label={shuffle ? 'Turn off shuffle' : 'Shuffle'}
              aria-pressed={shuffle}
              data-tooltip={shuffle ? 'Turn off shuffle' : 'Shuffle'}
              onClick={() => player.setShuffle(!shuffle)}
            >
              <Icon name="shuffle" />
            </button>

            <button
              type="button"
              className="player-icon-button"
              aria-label="Previous track"
              data-tooltip="Previous"
              disabled={!canGoBack}
              onClick={player.previous}
            >
              <Icon name="skip-previous" className="icon-filled" />
            </button>

            {playButton}

            {nextButton}

            <button
              type="button"
              className="player-icon-button player-repeat-button"
              aria-label={repeatLabel[repeat]}
              aria-pressed={repeat !== 'off'}
              data-tooltip={repeatLabel[repeat]}
              onClick={() => player.setRepeat(nextRepeat[repeat])}
            >
              <Icon name={repeat === 'one' ? 'repeat-one' : 'repeat'} />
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
              style={fill(position, duration)}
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
      )}

      {!onExpand && (
        <div className="player-extras">
          <PlayerQueue />

          <AddToPlaylist
            key={track.id}
            songId={track.id}
            className="player-icon-button"
            icon={<Icon name="playlist-add" />}
            tooltip="Add to playlist"
          />

          <VolumeControl volume={volume} muted={muted} onVolume={player.setVolume} onMute={player.toggleMute} />
        </div>
      )}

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

    </div>
  );
}
