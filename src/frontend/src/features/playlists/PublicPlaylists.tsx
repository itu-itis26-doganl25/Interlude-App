import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { links } from '../../app/paths';
import { playlistApi, playlistErrorMessage } from './api';
import type { PlaylistPage } from './api';
import './playlists.css';

export function PublicPlaylists({ userId }: { userId: number }) {
  return <PublicPlaylistList key={userId} userId={userId} />;
}

function PublicPlaylistList({ userId }: { userId: number }) {
  const [data, setData] = useState<PlaylistPage | null>(null);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;

    setLoading(true);
    setError('');
    setData(null);

    playlistApi.forUser(userId, page)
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
  }, [userId, page, revision]);

  return (
    <section className="playlist-page" aria-label="Public playlists">
      <h2>Public playlists</h2>

      {loading ? (
        <p role="status">Loading public playlists...</p>
      ) : error ? (
        <div role="alert">
          <p>{error}</p>
          <button
            className="playlist-button"
            onClick={() => setRevision((value) => value + 1)}
          >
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
                <span className="playlist-art" aria-hidden="true">
                  ♫
                </span>
                <h3>{playlist.name}</h3>
                <p>
                  {playlist.item_count}
                  {playlist.item_count === 1 ? ' song' : ' songs'}
                </p>
              </Link>
            ))}
          </div>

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
        </>
      ) : (
        <p>No public playlists yet.</p>
      )}
    </section>
  );
}
