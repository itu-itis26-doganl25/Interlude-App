import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { playlistApi, playlistErrorMessage } from './api';
import type { PlaylistPage } from './api';
import './playlists.css';

export interface AddToPlaylistProps {
  songId: number;
  disabled?: boolean;
  /** Button style (default: the playlist pages' text button). */
  className?: string;
  /** Show this icon instead of the text (the label stays for screen readers). */
  icon?: ReactNode;
  /** Explanation shown on hover. */
  tooltip?: string;
}

export function AddToPlaylist({
  songId,
  disabled = false,
  className = 'playlist-button',
  icon,
  tooltip,
}: AddToPlaylistProps) {
  const [open, setOpen] = useState(false);

  return (
    <div className="playlist-picker">
      <button
        className={className}
        type="button"
        disabled={disabled}
        aria-expanded={open && !disabled}
        onClick={() => setOpen((value) => !value)}
        aria-label={icon ? 'Add to playlist' : undefined}
        data-tooltip={tooltip}
      >
        {icon ?? 'Add to playlist'}
      </button>

      {open && !disabled && (
        <PlaylistPicker
          key={songId}
          submitLabel="Add song"
          add={async (playlistId) => {
            await playlistApi.addSong(playlistId, songId);
            return 'Song added to playlist.';
          }}
        />
      )}
    </div>
  );
}

/** Contributor: A (Şevval). Adds every song of an album to one of your playlists. */
export function AddAlbumToPlaylist({ albumId, disabled = false, className = 'playlist-button', icon, tooltip }: {
  albumId: number;
  disabled?: boolean;
  /** Button style, so it matches the buttons next to it. */
  className?: string;
  /** Show this icon instead of the text (the label stays for screen readers). */
  icon?: ReactNode;
  /** Explanation shown on hover. */
  tooltip?: string;
}) {
  const [open, setOpen] = useState(false);

  return (
    <div className="playlist-picker">
      <button
        className={className}
        type="button"
        disabled={disabled}
        aria-expanded={open && !disabled}
        onClick={() => setOpen((value) => !value)}
        aria-label={icon ? 'Add album to playlist' : undefined}
        data-tooltip={tooltip}
      >
        {icon ?? 'Add album to playlist'}
      </button>

      {open && !disabled && (
        <PlaylistPicker
          key={albumId}
          submitLabel="Add album"
          add={async (playlistId) => {
            const { added, skipped } = await playlistApi.addAlbum(playlistId, albumId);
            const songs = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;
            if (added.length === 0) return 'All of this album’s songs are already in that playlist.';
            return skipped
              ? `Added ${songs(added.length)}; ${skipped} already in the playlist.`
              : `Added ${songs(added.length)} to the playlist.`;
          }}
        />
      )}
    </div>
  );
}

/** Lists your playlists; `add` does the adding and returns the message to show. */
function PlaylistPicker({ submitLabel, add }: {
  submitLabel: string;
  add: (playlistId: number) => Promise<string>;
}) {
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

  async function submit() {
    if (!selected || busy) return;

    setBusy(true);
    setError('');
    setFeedback('');

    try {
      setFeedback(await add(Number(selected)));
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
                onClick={submit}
              >
                {busy ? 'Adding...' : submitLabel}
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
