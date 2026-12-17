// Now playing panel with the room's audio (#101, WBS-11.2). Participants hear
// the host's song through the media server; the song, position and pause state
// come from its data channel.

import { useContext, useEffect } from 'react';

import { Icon } from '../../components/Icon';
import { PlayerContext } from '../player/PlayerContext';
import type { RoomSong } from './api';
import { RoomHostControls } from './RoomHostControls';
import type { RoomCommand } from './RoomHostControls';
import { RoomSongLink } from './RoomLinks';
import { formatPlaybackTime } from './roomMediaConnection';
import { roomPlayback } from './roomPlayback';
import { useRoomMedia } from './useRoomMedia';
import type { RoomMediaStatus } from './useRoomMedia';

interface RoomNowPlayingProps {
  roomId: string;
  /** Shown in the player bar while you listen: "Playing in {roomName}". */
  roomName: string;
  /** Connect to the room audio (participants only). */
  enabled: boolean;
  /** The room's song from Django, shown until the media server says otherwise. */
  fallbackSong: RoomSong | null;
  /** Given only to the host and co-hosts: shows the playback controls. */
  host?: {
    queueLength: number;
    connected: boolean;
    onCommand: RoomCommand;
    /** Play the next song when one ends: only one page may do it (the host's). */
    autoAdvance?: boolean;
  };
}

const STATUS_TEXT: Partial<Record<RoomMediaStatus, string>> = {
  connecting: 'Connecting to room audio...',
  reconnecting: 'Reconnecting to room audio...',
  unavailable: 'Room audio is not available right now.',
};

export function RoomNowPlaying({ roomId, roomName, enabled, fallbackSong, host }: RoomNowPlayingProps) {
  const { status, state } = useRoomMedia({ roomId, enabled });
  const player = useContext(PlayerContext);

  const song = state?.song ?? fallbackSong;
  const duration = state?.duration ?? 0;
  const position = Math.min(state?.position ?? 0, duration || Infinity);
  const showProgress = enabled && state !== null && state.song !== null;
  const statusText = enabled ? STATUS_TEXT[status] : undefined;

  // Player room mode: the player bar shows the room's song while you are in
  // the room, and goes back to your own player when you leave.
  useEffect(() => {
    if (!enabled) return;
    roomPlayback.set({
      roomId,
      roomName,
      song,
      playing: state?.playing ?? false,
      position: state?.position ?? 0,
      duration: state?.song ? state.duration : 0,
      status,
    });
  }, [enabled, roomId, roomName, song, state, status]);

  useEffect(() => {
    if (!enabled) return;
    return () => roomPlayback.clear(roomId);
  }, [enabled, roomId]);

  // Your own music stops while you listen to the room.
  const playerStatus = player?.status;
  const pausePlayer = player?.pause;
  useEffect(() => {
    if (enabled && (playerStatus === 'playing' || playerStatus === 'loading')) pausePlayer?.();
  }, [enabled, playerStatus, pausePlayer]);

  return (
    <section className="room-panel room-now-playing" aria-labelledby="now-playing-title">
      <span className="feature-icon feature-icon-lavender">
        <Icon name="music" />
      </span>

      <h2 id="now-playing-title">Now playing</h2>

      <p className="room-now-playing-title">
        {song ? <RoomSongLink song={song} /> : 'No track playing'}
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

      {statusText && (
        <p className="room-now-playing-status" role="status">
          {statusText}
        </p>
      )}
    </section>
  );
}
