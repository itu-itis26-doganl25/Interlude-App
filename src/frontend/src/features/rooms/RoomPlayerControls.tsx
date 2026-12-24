// The player bar in room mode (WBS-8.2, WBS-11.2): the room's song and
// progress, read only; volume and mute are the listener's own. Away from the
// room page it links back to the room and lets you leave it.

import { useState } from 'react';
import { Link } from 'react-router-dom';

import { links } from '../../app/paths';
import { Icon } from '../../components/Icon';
import { useAudioOutputWaiting } from '../../lib/audio/tabAudioOutput';
import { MiniPlayer } from '../player/MiniPlayer';
import { VolumeControl } from '../player/VolumeControl';
import { RoomSongArtwork } from './RoomSongArtwork';
import { roomsApi } from './api';
import { RoomSongLink } from './RoomLinks';
import { formatPlaybackTime } from './roomMediaConnection';
import { roomPlayback, useRoomPageId, useRoomVolume } from './roomPlayback';
import type { RoomPlayback } from './roomPlayback';

const STATUS_TEXT: Partial<Record<RoomPlayback['status'], string>> = {
  connecting: 'Connecting to room audio...',
  reconnecting: 'Reconnecting to room audio...',
  unavailable: 'Room audio is not available right now.',
};

export function RoomPlayerControls({ room, onExpand }: { room: RoomPlayback; onExpand?: () => void }) {
  const { volume, muted } = useRoomVolume();
  const waitingForAudio = useAudioOutputWaiting();
  const { song, duration } = room;
  const position = Math.min(room.position, duration || room.position);
  const statusText = STATUS_TEXT[room.status];
  const onRoomPage = useRoomPageId() === room.roomId;
  const [leaving, setLeaving] = useState(false);
  const [leaveError, setLeaveError] = useState('');

  async function leave() {
    setLeaving(true);
    setLeaveError('');
    try {
      await roomsApi.leave(room.roomId);
      roomPlayback.stopListening(room.roomId);
    } catch {
      setLeaveError('Could not leave the room. Try again.');
      setLeaving(false);
    }
  }

  const artwork = (
    <span className="player-art" aria-hidden="true">
      <RoomSongArtwork song={song} fallback="rooms" />
    </span>
  );

  if (onExpand) {
    return (
      <MiniPlayer artwork={artwork} title={song?.title ?? 'Nothing playing in the room'}
        subtitle={waitingForAudio ? 'Audio is playing in another tab' : statusText ?? `Playing in ${room.roomName}`}
        position={position} duration={duration} onExpand={onExpand}>
        <button type="button" className="player-icon-button player-mini-mute"
          aria-label={muted ? 'Unmute' : 'Mute'} onClick={roomPlayback.toggleMute}>
          <Icon name={muted ? 'volume-off' : 'volume'} />
        </button>
      </MiniPlayer>
    );
  }

  return (
    <div className="player-controls player-room-mode">
      <div className="player-track-info">
        {artwork}
        <div className="player-message">
          <strong>{song ? <RoomSongLink song={song} /> : 'Nothing playing in the room'}</strong>
          <span>
            Playing in{' '}
            {onRoomPage ? room.roomName : (
              <Link className="player-room-link" to={links.room(room.roomId)}>
                {room.roomName}
              </Link>
            )}
          </span>
        </div>
      </div>

      <div className="player-transport">
        <div className="player-transport-buttons">
          <span className="player-room-label">
            {waitingForAudio ? 'Audio is playing in another tab' : statusText ?? (song ? (room.playing ? 'Room is playing' : 'Paused by the host') : 'Waiting for the host')}
          </span>
        </div>

        {song && (
          <div className="player-progress">
            <span>{formatPlaybackTime(position)}</span>
            <progress
              max={duration || 1}
              value={duration ? position : 0}
              aria-label="Room playback position"
            />
            <span>{duration ? formatPlaybackTime(duration) : '–:––'}</span>
          </div>
        )}
      </div>

      <div className="player-extras">
        {!onRoomPage && (
          <button
            type="button"
            className="player-icon-button"
            aria-label={leaving ? 'Leaving room' : 'Leave room'}
            data-tooltip={leaving ? 'Leaving room...' : 'Leave room'}
            aria-busy={leaving}
            disabled={leaving}
            onClick={() => void leave()}
          >
            <Icon name="leave" />
          </button>
        )}
        {leaveError && <span className="player-room-error" role="alert">{leaveError}</span>}
        <VolumeControl volume={volume} muted={muted} onVolume={roomPlayback.setVolume} onMute={roomPlayback.toggleMute} />
      </div>
    </div>
  );
}
