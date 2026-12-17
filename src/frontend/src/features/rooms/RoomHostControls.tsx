// Host playback controls for the room (WBS-11.2, FR-32–FR-34): play, pause,
// seek, choose a song and play the next queued one. Django checks that the
// sender is the host; this only hides the controls from everyone else.

import { useEffect, useId, useRef, useState } from 'react';
import type { FormEvent } from 'react';

import { Icon } from '../../components/Icon';

import type { RoomSong } from './api';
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
  searchSongs: (query: string) => Promise<RoomSong[]>;
}

export function RoomHostControls({
  state,
  song,
  queueLength,
  connected,
  onCommand,
  searchSongs,
}: RoomHostControlsProps) {
  const [seekDraft, setSeekDraft] = useState<number | null>(null);
  const [notice, setNotice] = useState('');
  const [picking, setPicking] = useState(false);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<RoomSong[] | null>(null);
  const [searching, setSearching] = useState(false);
  const searchId = useId();

  // Play the next queued song when the current one ends (the host's page does this).
  const previous = useRef<RoomMediaState | null>(null);
  useEffect(() => {
    const prev = previous.current;
    previous.current = state;
    if (queueLength > 0 && songEnded(prev, state)) onCommand('playback.next');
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

  async function handleSearch(event: FormEvent) {
    event.preventDefault();
    if (!query.trim() || searching) return;
    setSearching(true);
    try {
      setResults(await searchSongs(query));
    } catch {
      setResults(null);
      setNotice('Could not search songs. Try again.');
    } finally {
      setSearching(false);
    }
  }

  function playSong(choice: RoomSong) {
    if (command('playback.load', { song_id: choice.id })) {
      setPicking(false);
      setQuery('');
      setResults(null);
    }
  }

  return (
    <div className="room-host-controls">
      {duration > 0 && (
        <div className="room-now-playing-progress">
          <span>{formatPlaybackTime(position)}</span>
          <input
            type="range"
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
          aria-label="Play a song"
          data-tooltip="Play a song"
          aria-expanded={picking}
          aria-controls={searchId}
          disabled={!connected}
          onClick={() => setPicking((open) => !open)}
        >
          <Icon name="search" />
        </button>
      </div>

      {picking && (
        <div id={searchId} className="room-host-picker">
          <form className="room-host-search" onSubmit={handleSearch}>
            <input
              type="search"
              value={query}
              placeholder="Search songs"
              aria-label="Search songs to play"
              onChange={(event) => setQuery(event.target.value)}
            />
            <button
              type="submit"
              className="playlist-button"
              disabled={searching || !query.trim()}
            >
              {searching ? 'Searching...' : 'Search'}
            </button>
          </form>

          {results !== null && (results.length === 0 ? (
            <p className="room-now-playing-status">No songs found.</p>
          ) : (
            <ul className="room-participants" aria-label="Songs to play">
              {results.map((result) => (
                <li key={result.id}>
                  <span className="room-participant-name">{result.title}</span>
                  <button
                    type="button"
                    className="room-participant-action"
                    aria-label={`Play ${result.title}`}
                    disabled={!connected}
                    onClick={() => playSong(result)}
                  >
                    Play
                  </button>
                </li>
              ))}
            </ul>
          ))}
        </div>
      )}

      {notice && (
        <p className="room-now-playing-status" role="alert">{notice}</p>
      )}
    </div>
  );
}
