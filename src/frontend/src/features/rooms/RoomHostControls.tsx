// Host playback controls for the room (WBS-11.2, FR-32–FR-34): play, pause,
// seek, choose a song and play the next queued one. The host and co-hosts get
// them; Django checks the sender, this only hides them from everyone else.

import { useEffect, useRef, useState } from 'react';
import type { CSSProperties } from 'react';

import { Icon } from '../../components/Icon';

import type { RoomSong } from './api';
import { PlaySongDialog } from './PlaySongDialog';
import { formatPlaybackTime, songEnded } from './roomMediaConnection';
import type { RoomMediaState } from './roomMediaConnection';

/** Sends a room socket message; false if the socket is not open. */
export type RoomCommand = (type: string, payload?: Record<string, unknown>) => boolean;

interface RoomHostControlsProps {
  state: RoomMediaState | null;
  /** The room's song from Django, so play/pause work before the audio connects. */
  song: RoomSong | null;
  queueLength: number;
  connected: boolean;
  onCommand: RoomCommand;
}

export function RoomHostControls({
  state,
  song,
  queueLength,
  connected,
  onCommand,
}: RoomHostControlsProps) {
  const [seekDraft, setSeekDraft] = useState<number | null>(null);
  const [notice, setNotice] = useState('');
  const [picking, setPicking] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);

  function closePicker() {
    setPicking(false);
    triggerRef.current?.focus();
  }

  // Play the next queued song when the current one ends. Every page of the
  // host and co-hosts says so; `after` names the song that ended, so Django
  // moves on only once however many of them do.
  const previous = useRef<RoomMediaState | null>(null);
  useEffect(() => {
    const prev = previous.current;
    previous.current = state;
    if (queueLength > 0 && prev?.song && songEnded(prev, state)) {
      onCommand('playback.next', { after: prev.song.id });
    }
  }, [state, queueLength, onCommand]);

  const hasSong = song !== null;
  const playing = state?.playing ?? false;
  const duration = state?.song ? state.duration : 0;
  const position = seekDraft ?? Math.min(state?.position ?? 0, duration);

  function command(type: string, payload: Record<string, unknown> = {}) {
    if (onCommand(type, payload)) {
      setNotice('');
      return true;
    }
    setNotice('Not connected to the room. Try again in a moment.');
    return false;
  }

  function commitSeek() {
    if (seekDraft === null) return;
    command('playback.seek', { position: seekDraft });
    setSeekDraft(null);
  }

  return (
    <div className="room-host-controls">
      {duration > 0 && (
        <div className="room-now-playing-progress">
          <span>{formatPlaybackTime(position)}</span>
          <input
            type="range"
            style={{ '--fill': `${Math.min(100, Math.max(0, position / duration * 100))}%` } as CSSProperties}
            min={0}
            max={Math.floor(duration)}
            step={1}
            value={Math.floor(position)}
            disabled={!connected}
            aria-label="Seek"
            onChange={(event) => setSeekDraft(Number(event.target.value))}
            onPointerUp={commitSeek}
            onKeyUp={commitSeek}
            onBlur={commitSeek}
          />
          <span>{formatPlaybackTime(duration)}</span>
        </div>
      )}

      <div className="room-host-buttons">
        <button
          type="button"
          className="round-button round-button-play"
          aria-label={playing ? 'Pause' : 'Play'}
          data-tooltip={playing ? 'Pause' : 'Play'}
          disabled={!connected || !hasSong}
          onClick={() => command(playing ? 'playback.pause' : 'playback.play')}
        >
          <Icon name={playing ? 'pause' : 'play'} className="icon-filled" />
        </button>

        <button
          type="button"
          className="round-button"
          aria-label="Play next"
          data-tooltip="Play next in queue"
          disabled={!connected || queueLength === 0}
          onClick={() => command('playback.next')}
        >
          <Icon name="skip-next" className="icon-filled" />
        </button>

        <button
          type="button"
          className="round-button"
          ref={triggerRef}
          aria-label="Play a song"
          data-tooltip="Play a song"
          aria-haspopup="dialog"
          aria-expanded={picking}
          disabled={!connected}
          onClick={() => setPicking(true)}
        >
          <Icon name="search" />
        </button>
      </div>

      {picking && (
        <PlaySongDialog
          connected={connected}
          onPlay={(choice) => command('playback.load', { song_id: choice.id })}
          onClose={closePicker}
        />
      )}

      {notice && !picking && (
        <p className="room-now-playing-status" role="alert">{notice}</p>
      )}
    </div>
  );
}
