// Now playing panel with the room's audio (#101, WBS-11.2). Participants hear
// the host's song through the media server; the song, position and pause state
// come from its data channel.

import { Icon } from '../../components/Icon';
import type { RoomSong } from './api';
import { RoomHostControls } from './RoomHostControls';
import type { RoomCommand } from './RoomHostControls';
import { formatPlaybackTime } from './roomMediaConnection';
import { useRoomMedia } from './useRoomMedia';
import type { RoomMediaStatus } from './useRoomMedia';

interface RoomNowPlayingProps {
  roomId: string;
  /** Connect to the room audio (participants only). */
  enabled: boolean;
  /** The room's song from Django, shown until the media server says otherwise. */
  fallbackSong: RoomSong | null;
  /** Given only to the host: shows the playback controls. */
  host?: {
    queueLength: number;
    connected: boolean;
    onCommand: RoomCommand;
    searchSongs: (query: string) => Promise<RoomSong[]>;
  };
}

const STATUS_TEXT: Partial<Record<RoomMediaStatus, string>> = {
  connecting: 'Connecting to room audio...',
  reconnecting: 'Reconnecting to room audio...',
  unavailable: 'Room audio is not available right now.',
};

export function RoomNowPlaying({ roomId, enabled, fallbackSong, host }: RoomNowPlayingProps) {
  const { status, state, blocked, startAudio } = useRoomMedia({ roomId, enabled });

  const song = state?.song ?? fallbackSong;
  const duration = state?.duration ?? 0;
  const position = Math.min(state?.position ?? 0, duration || Infinity);
  const showProgress = enabled && state !== null && state.song !== null;
  const statusText = enabled ? STATUS_TEXT[status] : undefined;

  return (
    <section className="room-panel room-now-playing" aria-labelledby="now-playing-title">
      <span className="feature-icon feature-icon-lavender">
        <Icon name="music" />
      </span>

      <h2 id="now-playing-title">Now playing</h2>

      <p className="room-now-playing-title">
        {song?.title ?? 'No track playing'}
        {showProgress && !state.playing && (
          <span className="room-label room-now-playing-paused">Paused</span>
        )}
      </p>

      {showProgress && !host && (
        <div className="room-now-playing-progress">
          <span>{formatPlaybackTime(position)}</span>
          <progress
            max={duration || 1}
            value={duration ? position : 0}
            aria-label="Song progress"
          />
          <span>{duration ? formatPlaybackTime(duration) : '–:––'}</span>
        </div>
      )}

      {enabled && host && (
        <RoomHostControls state={state} song={song} {...host} />
      )}

      {enabled && blocked && (
        <button
          type="button"
          className="playlist-button playlist-button-primary"
          onClick={startAudio}
        >
          Click to listen
        </button>
      )}

      {statusText && (
        <p className="room-now-playing-status" role="status">
          {statusText}
        </p>
      )}
    </section>
  );
}
