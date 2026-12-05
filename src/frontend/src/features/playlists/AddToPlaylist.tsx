import { useEffect, useState } from 'react';
import { playlistApi, playlistErrorMessage } from './api';
import type { PlaylistPage } from './api';
import './playlists.css';

export interface AddToPlaylistProps {
  songId: number;
  disabled?: boolean;
}

export function AddToPlaylist({
  songId,
  disabled = false,
}: AddToPlaylistProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="playlist-picker">
      <button
        className="playlist-button"
        type="button"
        disabled={disabled}
        aria-expanded={open && !disabled}
        onClick={() => setOpen((value) => !value)}
      >
        Add to playlist
      </button>

      {open && !disabled && (
        <PlaylistPicker key={songId} songId={songId} />
      )}
    </div>
  );
}

function PlaylistPicker({ songId }: { songId: number }) {
  const [data, setData] = useState<PlaylistPage | null>(null);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');

  useEffect(() => {
    let active = true;

    setLoading(true);
    setError('');
    setSelected('');
    setFeedback('');

    playlistApi.list(page)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((err: unknown) => {
        if (active) setError(playlistErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page, revision]);

  async function addSong() {
    if (!selected || busy) return;

    setBusy(true);
    setError('');
    setFeedback('');

    try {
      await playlistApi.addSong(Number(selected), songId);
      setFeedback('Song added to playlist.');
    } catch (err) {
      setError(playlistErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="playlist-panel">
      {loading ? (
        <p role="status">Loading playlists...</p>
      ) : (
        <>
          {data?.results.length ? (
            <>
              <label>
                Choose a playlist
                <select
                  value={selected}
                  disabled={busy}
                  onChange={(event) => {
                    setSelected(event.target.value);
                    setFeedback('');
                  }}
                >
                  <option value="">Select playlist</option>
                  {data.results.map((playlist) => (
                    <option key={playlist.id} value={playlist.id}>
                      {playlist.name}
                    </option>
                  ))}
                </select>
              </label>

              <button
                className="playlist-button"
                type="button"
                disabled={!selected || busy}
                onClick={addSong}
              >
                {busy ? 'Adding...' : 'Add song'}
              </button>

              <div className="playlist-pagination">
                <button
                  className="playlist-button"
                  type="button"
                  disabled={!data.previous || busy}
                  onClick={() => setPage((value) => value - 1)}
                >
                  Previous
                </button>
                <span>Page {page}</span>
                <button
                  className="playlist-button"
                  type="button"
                  disabled={!data.next || busy}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Next
                </button>
              </div>
            </>
          ) : !error ? (
            <p>Create a playlist first.</p>
          ) : null}
        </>
      )}

      {error && (
        <>
          <p role="alert">{error}</p>
          <button
            className="playlist-button"
            type="button"
            disabled={busy}
            onClick={() => setRevision((value) => value + 1)}
          >
            Refresh playlists
          </button>
        </>
      )}

      {feedback && <p role="status">{feedback}</p>}
    </div>
  );
}
