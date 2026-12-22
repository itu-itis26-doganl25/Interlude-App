// Now playing panel with the room's audio (#101, WBS-11.2). Participants hear
// the host's song through the media server; the song, position and pause state
// come from its data channel.

import { useContext, useEffect } from 'react';

import { RoomSongArtwork } from './RoomSongArtwork';
import { Icon } from '../../components/Icon';
import { PlayerContext } from '../player/PlayerContext';
import type { RoomSong } from './api';
import { RoomHostControls } from './RoomHostControls';
import type { RoomCommand } from './RoomHostControls';
import { RoomSongLink } from './RoomLinks';
import { formatPlaybackTime } from './roomMediaConnection';
import { roomPlayback, useRoomPlayback, useRoomVolume } from './roomPlayback';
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
  };
}

const STATUS_TEXT: Partial<Record<RoomMediaStatus, string>> = {
  connecting: 'Connecting to room audio...',
  reconnecting: 'Reconnecting to room audio...',
  unavailable: 'Room audio is not available right now.',
};

export function RoomNowPlaying({ roomId, roomName, enabled, fallbackSong, host }: RoomNowPlayingProps) {
  // The audio itself plays in RoomListening (app layout), so it carries on
  // when you leave this page; this panel shows what it hears.
  const current = useRoomPlayback();
  const { muted, volume } = useRoomVolume();
  const heard = enabled && current?.roomId === roomId ? current : null;
  const status: RoomMediaStatus = heard?.status ?? 'idle';
  const state = heard?.state ?? null;
  const player = useContext(PlayerContext);

  const song = state?.song ?? fallbackSong;
  const duration = state?.duration ?? 0;
  const position = Math.min(state?.position ?? 0, duration || Infinity);
  const showProgress = enabled && state !== null && state.song !== null;
  const statusText = enabled ? STATUS_TEXT[status] : undefined;

  // This room's page is open (RoomListening keeps you in the room when it closes).
  useEffect(() => roomPlayback.openPage(roomId), [roomId]);

  // Participants listen to the room; this also keeps Django's song current.
  useEffect(() => {
    if (enabled) roomPlayback.listen({ roomId, roomName, song: fallbackSong });
  }, [enabled, roomId, roomName, fallbackSong]);

  // Your own music stops while you listen to the room.
  const playerStatus = player?.status;
  const pausePlayer = player?.pause;
  useEffect(() => {
    if (enabled && (playerStatus === 'playing' || playerStatus === 'loading')) pausePlayer?.();
  }, [enabled, playerStatus, pausePlayer]);

  return (
    <section className="room-panel room-now-playing" aria-labelledby="now-playing-title">
      <span className="feature-icon feature-icon-lavender">
        <RoomSongArtwork song={song} fallback="music" />
      </span>

      {/* The panel keeps its name for screen readers; on screen the song speaks for itself. */}
      <h2 id="now-playing-title" className="sr-only">Now playing</h2>

      <p className="room-now-playing-title">
        {song ? <RoomSongLink song={song} /> : 'No track playing'}
        {showProgress && !state.playing && (
          <span className="room-label room-now-playing-paused">Paused</span>
        )}
        {enabled && (
          <button
            type="button"
            className="round-button round-button-sm room-mute-button"
            aria-label={muted ? 'Unmute room audio' : 'Mute room audio'}
            data-tooltip={muted ? 'Unmute room audio' : 'Mute room audio'}
            onClick={roomPlayback.toggleMute}
          >
            <Icon name={muted || volume === 0 ? 'volume-off' : 'volume'} />
          </button>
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
