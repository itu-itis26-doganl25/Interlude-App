// "Add songs" pop-up on the owner's playlist page: search the catalogue, add with one click.
import { useEffect, useRef, useState } from 'react';
import { catalogueApi } from '../catalogue/api';
import type { Song } from '../catalogue/api';
import { formatDuration } from '../catalogue/format';
import { playlistApi, playlistErrorMessage } from './api';
import { DialogShell } from './PlaylistDialogs';
import './playlists.css';

const RESULT_COUNT = 8;
const TYPING_DELAY_MS = 300;

/**
 * Songs already in the playlist show as "Added" (a song can only be added
 * again from elsewhere, so duplicates are not made by accident).
 */
export function AddSongsDialog({ playlistId, songIdsInPlaylist, onAdded, onClose }: {
  playlistId: number;
  songIdsInPlaylist: ReadonlySet<number>;
  /** Called after a song is added, so the page reloads its track list. */
  onAdded: () => void;
  onClose: () => void;
}) {
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => searchRef.current?.focus(), []);
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<Song[] | null>(null);
  const [searching, setSearching] = useState(false);
  const [searchError, setSearchError] = useState(false);
  const [adding, setAdding] = useState<number | null>(null);
  const [addError, setAddError] = useState('');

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
          setResults(page.results);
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

  async function add(song: Song) {
    if (adding !== null) return;
    setAdding(song.id);
    setAddError('');
    try {
      await playlistApi.addSong(playlistId, song.id);
      onAdded();
      onClose(); // back to the playlist, where the new song now shows
    } catch (err) {
      setAddError(playlistErrorMessage(err));
      setAdding(null);
    }
  }

  return (
    <DialogShell title="Add songs" titleId="add-songs-heading" onClose={onClose} wide>
      <input
        ref={searchRef}
        className="playlist-dialog-search"
        type="search"
        aria-label="Search songs to add"
        placeholder="Search by song, artist or album"
        value={query}
        onChange={(event) => setQuery(event.target.value)}
      />

      {addError && <p role="alert">{addError}</p>}

      {!query.trim() ? (
        <p>Find songs in the catalogue and add them to this playlist.</p>
      ) : searching && results === null ? (
        <p role="status">Searching...</p>
      ) : searchError ? (
        <p role="alert">Search is not available right now. Please try again.</p>
      ) : results && results.length === 0 ? (
        <p>No songs match “{query.trim()}”.</p>
      ) : results && (
        <ul className="playlist-tracks playlist-search-results" aria-label="Search results">
          {results.map((song) => {
            const added = songIdsInPlaylist.has(song.id);
            return (
              <li className="playlist-track" key={song.id}>
                <div className="playlist-track-info">
                  <strong>{song.title}</strong>
                  <span>{song.artist.username}</span>
                </div>
                <span>{formatDuration(song.duration_seconds)}</span>
                <button
                  type="button"
                  className="playlist-button"
                  aria-label={added ? `${song.title} is in this playlist` : `Add ${song.title}`}
                  disabled={added || adding !== null}
                  onClick={() => add(song)}
                >
                  {added ? 'Added' : adding === song.id ? 'Adding...' : 'Add'}
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </DialogShell>
  );
}
