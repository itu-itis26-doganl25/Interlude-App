// "Liked songs": the songs you liked, shown like a playlist. Always private:
// it is built from your likes, so it stays in sync and nobody else sees it.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { links, paths } from '../../app/paths';
import { Icon } from '../../components/Icon';
import { catalogueApi } from '../catalogue/api';
import type { Page, Song } from '../catalogue/api';
import { formatDuration } from '../catalogue/format';
import { usePlayer } from '../player/PlayerContext';
import { playlistErrorMessage } from '../playlists/api';
import '../playlists/playlists.css';
import { libraryApi } from './api';

export function LikedSongsPage() {
  const player = usePlayer();
  const [data, setData] = useState<Page<Song> | null>(null);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [removing, setRemoving] = useState<number | null>(null);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    libraryApi.likedSongs(page)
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

  async function unlike(song: Song) {
    if (removing !== null) return;
    setRemoving(song.id);
    setActionError('');
    try {
      await catalogueApi.unlike(song.id);
      setData((current) => current && {
        ...current,
        count: current.count - 1,
        results: current.results.filter((item) => item.id !== song.id),
      });
    } catch {
      setActionError(`Could not remove “${song.title}”. Please try again.`);
    } finally {
      setRemoving(null);
    }
  }

  const songs = data?.results ?? [];
  const playable = songs.filter((song) => song.is_published);
  const count = data?.count ?? 0;

  return (
    <section className="playlist-page">
      <Link to={paths.playlists}>Back to my library</Link>

      <header className="playlist-header">
        <span className="playlist-eyebrow">YOUR LIBRARY</span>
        <h1>Liked songs</h1>
        <p>Private · only you can see it</p>
        {data && <p>{count} {count === 1 ? 'song' : 'songs'}</p>}
      </header>

      <div className="playlist-form-row">
        <button
          className="round-button round-button-play"
          disabled={playable.length === 0}
          onClick={() => player.playTracks(playable)}
          aria-label="Play all"
          data-tooltip="Play all"
        >
          <Icon name="play" className="icon-filled" />
        </button>
        <button
          className="round-button"
          disabled={loading}
          onClick={() => setRevision((value) => value + 1)}
          aria-label="Refresh"
          data-tooltip="Refresh"
        >
          <Icon name="refresh" />
        </button>
      </div>

      {actionError && <p role="alert">{actionError}</p>}

      {loading && !data ? (
        <p role="status">Loading liked songs...</p>
      ) : error ? (
        <div className="playlist-panel" role="alert">
          <p>{error}</p>
          <button className="playlist-button" onClick={() => setRevision((value) => value + 1)}>
            Try again
          </button>
        </div>
      ) : songs.length === 0 ? (
        <div className="playlist-panel">
          <h2>No liked songs yet</h2>
          <p>Press the heart on a song to keep it here.</p>
        </div>
      ) : (
        <div className="playlist-panel">
          <h2>Songs</h2>
          <ol className="playlist-tracks" aria-label="Liked songs">
            {songs.map((song) => (
              <li className="playlist-track" key={song.id}>
                <div className="playlist-track-info">
                  <Link to={links.track(String(song.id))}><strong>{song.title}</strong></Link>
                  <span>{song.artist.username}</span>
                </div>
                <span>{formatDuration(song.duration_seconds)}</span>
                <button
                  className="round-button round-button-sm round-button-remove"
                  aria-label={`Remove ${song.title}`}
                  data-tooltip={removing === song.id ? 'Removing...' : 'Remove from liked songs'}
                  disabled={removing !== null}
                  onClick={() => unlike(song)}
                >
                  <Icon name="close" />
                </button>
              </li>
            ))}
          </ol>

          {(data?.previous || data?.next) && (
            <div className="playlist-pagination">
              <button
                className="round-button round-button-sm"
                disabled={!data?.previous}
                onClick={() => setPage((value) => value - 1)}
                aria-label="Previous page"
                data-tooltip="Previous page"
              >
                <Icon name="arrow" className="icon-flip" />
              </button>
              <span>Page {page}</span>
              <button
                className="round-button round-button-sm"
                disabled={!data?.next}
                onClick={() => setPage((value) => value + 1)}
                aria-label="Next page"
                data-tooltip="Next page"
              >
                <Icon name="arrow" />
              </button>
            </div>
          )}
        </div>
      )}
    </section>
  );
}
