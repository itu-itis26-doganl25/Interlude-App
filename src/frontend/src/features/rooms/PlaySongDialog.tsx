// "Play a song" pop-up for the room host (WBS-11.2): search the catalogue and
// play a song for everyone. Same look as the playlist "Add songs" pop-up.

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { catalogueApi } from '../catalogue/api';
import type { Song } from '../catalogue/api';
import { formatDuration } from '../catalogue/format';
import { DialogShell } from '../playlists/PlaylistDialogs';

const RESULT_COUNT = 8;
const TYPING_DELAY_MS = 300;

export function PlaySongDialog({ connected, onPlay, onClose }: {
  connected: boolean;
  /** Sends playback.load; false if it could not be sent. */
  onPlay: (song: Song) => boolean;
  onClose: () => void;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => searchRef.current?.focus(), []);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Song[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [playError, setPlayError] = useState('');

  useEffect(() => {
    const search = query.trim();
    if (!search) {
      setResults(null);
      setSearching(false);
      return;
    }
    let active = true;
    setSearching(true);
    // Wait until typing pauses, so each key press is not a request.
    const timer = setTimeout(() => {
      catalogueApi.songs({ search, pageSize: RESULT_COUNT })
        .then((page) => {
          if (!active) return;
          // Only published songs can be played in a room.
          setResults(page.results.filter((song) => song.is_published));
          setSearchError(false);
        })
        .catch(() => {
          if (active) setSearchError(true);
        })
        .finally(() => {
          if (active) setSearching(false);
        });
    }, TYPING_DELAY_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [query]);

  function play(song: Song) {
    if (onPlay(song)) onClose();
    else setPlayError('Not connected to the room. Try again in a moment.');
  }

  // Rendered on <body>, so the backdrop covers the whole app (nav bar and
  // player too), not just the room panel it is opened from.
  return createPortal(
    <DialogShell title="Play a song" titleId="play-song-heading" onClose={onClose} wide>
      <input
        ref={searchRef}
        className="playlist-dialog-search"
        type="search"
        aria-label="Search songs to play"
        placeholder="Search by song, artist or album"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />

      {playError && <p role="alert">{playError}</p>}

      {!query.trim() ? (
        <p>Find a song in the catalogue to play for everyone in the room.</p>
      ) : searching && results === null ? (
        <p role="status">Searching...</p>
      ) : searchError ? (
        <p role="alert">Search is not available right now. Please try again.</p>
      ) : results && results.length === 0 ? (
        <p>No songs match “{query.trim()}”.</p>
      ) : results && (
        <ul className="playlist-tracks playlist-search-results" aria-label="Songs to play">
          {results.map((song) => (
            <li className="playlist-track" key={song.id}>
              <div className="playlist-track-info">
                <strong>{song.title}</strong>
                <span>{song.artist.username}</span>
              </div>
              <span>{formatDuration(song.duration_seconds)}</span>
              <button
                type="button"
                className="playlist-button playlist-button-primary"
                aria-label={`Play ${song.title}`}
                disabled={!connected}
                onClick={() => play(song)}
              >
                Play
              </button>
            </li>
          ))}
        </ul>
      )}
    </DialogShell>,
    document.body,
  );
}
