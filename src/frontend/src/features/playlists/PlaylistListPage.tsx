import { useCallback, useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { links } from '../../app/paths';
import {
  playlistApi,
  playlistErrorMessage,
} from './api';
import type { PlaylistPage } from './api';
import { CreatePlaylistDialog } from './CreatePlaylistDialog';
import { SavedAlbums } from '../library/SavedAlbums';
import { SavedPlaylists } from '../library/SavedPlaylists';
import './playlists.css';

export function PlaylistListPage() {
  const [data, setData] = useState<PlaylistPage | null>(null);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [creating, setCreating] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);

  const closeDialog = useCallback(() => {
    setCreating(false);
    openerRef.current?.focus(); // back to "New playlist"
  }, []);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setError('');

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

  return (
    <section className="playlist-page">
      <header className="playlist-header playlist-header-row">
        <div className="playlist-header">
          <span className="playlist-eyebrow">YOUR LIBRARY</span>
          <h1>My library</h1>
          <p>Your playlists, the albums you saved and playlists you saved from other people.</p>
        </div>
        <button
          ref={openerRef}
          type="button"
          className="playlist-button playlist-button-primary playlist-new-button"
          onClick={() => setCreating(true)}
        >
          <span aria-hidden="true">+</span> New playlist
        </button>
      </header>

      {creating && <CreatePlaylistDialog onClose={closeDialog} />}

      <div className="playlist-section-heading">
        <h2>Your playlists</h2>
        <button
          className="playlist-button"
          type="button"
          disabled={loading}
          onClick={() => setRevision((value) => value + 1)}
        >
          Refresh
        </button>
      </div>

      {loading ? (
        <p role="status">Loading playlists...</p>
      ) : error ? (
        <div className="playlist-panel" role="alert">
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
                <span className="playlist-visibility">
                  {playlist.is_displayed
                    ? 'Public · on your profile'
                    : playlist.is_public ? 'Public' : 'Private'}
                </span>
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
        <div className="playlist-panel">
          <h3>No playlists yet</h3>
          <p>Choose “New playlist” to start your collection.</p>
        </div>
      )}

      <SavedAlbums />

      <SavedPlaylists />
    </section>
  );
}
