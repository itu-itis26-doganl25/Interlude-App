import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { links } from '../../app/paths';
import {
  playlistApi,
  playlistErrorMessage,
} from './api';
import type { PlaylistPage } from './api';
import './playlists.css';

export function PlaylistListPage() {
  const navigate = useNavigate();
  const [data, setData] = useState<PlaylistPage | null>(null);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(true);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [formError, setFormError] = useState('');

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

  async function handleCreate(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();

    const trimmedName = name.trim();
    if (!trimmedName || creating) return;

    setCreating(true);
    setFormError('');

    try {
      const playlist = await playlistApi.create(trimmedName);
      navigate(links.playlist(String(playlist.id)));
    } catch (err) {
      setFormError(playlistErrorMessage(err));
    } finally {
      setCreating(false);
    }
  }

  return (
    <section className="playlist-page">
      <header className="playlist-header">
        <span className="playlist-eyebrow">YOUR LIBRARY</span>
        <h1>My playlists</h1>
        <p>Organize your favourite tracks and collections.</p>
      </header>

      <form className="playlist-panel" onSubmit={handleCreate}>
        <h2>Create a playlist</h2>
        <div className="playlist-form-row">
          <input
            aria-label="Playlist name"
            placeholder="Enter playlist name"
            value={name}
            maxLength={100}
            required
            onChange={(event) => setName(event.target.value)}
          />
          <button
            className="playlist-button"
            type="submit"
            disabled={!name.trim() || creating}
          >
            {creating ? 'Creating...' : 'Create playlist'}
          </button>
        </div>
        <p>New playlists are hidden from your public profile.</p>
        {formError && <p role="alert">{formError}</p>}
      </form>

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
                    ? 'Shown on profile'
                    : 'Hidden from profile'}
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
          <p>Create your first playlist to start your collection.</p>
        </div>
      )}
    </section>
  );
}
