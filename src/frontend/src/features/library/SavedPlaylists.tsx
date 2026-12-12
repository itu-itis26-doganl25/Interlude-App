// Other people's playlists the user saved, shown under their own on "My library".
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { links } from '../../app/paths';
import { playlistErrorMessage } from '../playlists/api';
import { libraryApi } from './api';
import { SaveButton } from './SaveButton';
import type { SavedPlaylistPage } from './api';
import '../playlists/playlists.css';

export function SavedPlaylists() {
  const [data, setData] = useState<SavedPlaylistPage | null>(null);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');

    libraryApi.savedPlaylists(page)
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

  return (
    <section aria-labelledby="saved-playlists-heading">
      <div className="playlist-section-heading">
        <h2 id="saved-playlists-heading">Saved playlists</h2>
      </div>

      {loading ? (
        <p role="status">Loading saved playlists...</p>
      ) : error ? (
        <div className="playlist-panel" role="alert">
          <p>{error}</p>
          <button className="playlist-button" onClick={() => setRevision((value) => value + 1)}>
            Try again
          </button>
        </div>
      ) : data?.results.length ? (
        <>
          <div className="playlist-grid">
            {data.results.map((playlist) => (
              <Link
                className="playlist-card"
                key={playlist.id}
                to={links.playlist(String(playlist.id))}
              >
                <span className="playlist-art" aria-hidden="true">♫</span>
                <h3>{playlist.name}</h3>
                <p>
                  {playlist.item_count}
                  {playlist.item_count === 1 ? ' song' : ' songs'}
                </p>
                <span className="playlist-visibility">by {playlist.owner.username}</span>
              </Link>
            ))}
          </div>

          {(data.previous || data.next) && (
            <div className="playlist-pagination">
              <button
                className="playlist-button"
                disabled={!data.previous}
                onClick={() => setPage((value) => value - 1)}
              >
                Previous
              </button>
              <span>Page {page}</span>
              <button
                className="playlist-button"
                disabled={!data.next}
                onClick={() => setPage((value) => value + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="playlist-panel">
          <h3>No saved playlists yet</h3>
          <p>Open someone else's playlist and choose “Save to my library” to keep it here.</p>
        </div>
      )}
    </section>
  );
}

/** Save / unsave button for someone else's playlist (its detail page). */
export function SavePlaylistButton({ playlistId }: { playlistId: number }) {
  return (
    <SaveButton
      itemKey={`playlist-${playlistId}`}
      load={() => libraryApi.playlistSaved(playlistId)}
      save={() => libraryApi.savePlaylist(playlistId)}
      unsave={() => libraryApi.unsavePlaylist(playlistId)}
      className="playlist-button"
    />
  );
}
