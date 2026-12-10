import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { paths } from '../../app/paths';
import { useSession } from '../../auth/SessionContext';
import { usePlayer } from '../player/PlayerContext';
import { playlistToTracks } from '../player/queue';

import {
  playlistApi,
  playlistErrorMessage,
  getPlayableSongIds,
} from './api';
import type { PlaylistDetail } from './api';
import './playlists.css';

function formatDuration(seconds: number): string {
  const minutes = Math.floor(seconds / 60);
  return `${minutes}:${String(seconds % 60).padStart(2, '0')}`;
}

export function PlaylistDetailPage() {
  const { playlistId } = useParams();
  const id = Number(playlistId);

  if (!Number.isSafeInteger(id) || id <= 0) {
    return (
      <section className="playlist-page">
        <h1>Playlist not found</h1>
        <Link to={paths.playlists}>Back to playlists</Link>
      </section>
    );
  }

  return <PlaylistDetails key={id} id={id} />;
}

function PlaylistDetails({ id }: { id: number }) {
  const navigate = useNavigate();
  const { session } = useSession();
  const player = usePlayer();

  const [playlist, setPlaylist] = useState<PlaylistDetail | null>(null);
  const [name, setName] = useState('');
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [revision, setRevision] = useState(0);
  const [confirmDelete, setConfirmDelete] = useState(false);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setError('');

    playlistApi.detail(id)
      .then((result) => {
        if (active) {
          setPlaylist(result);
          setName(result.name);
        }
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
  }, [id, revision]);

  const isOwner =
    session.status === 'authenticated' &&
    String(playlist?.owner.id) === session.userId;

  async function rename(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!isOwner || !playlist || !name.trim() || busy) return;

    setBusy(true);
    setActionError('');

    try {
      const updated = await playlistApi.update(id, {
        name: name.trim(),
      });
      setPlaylist((current) =>
        current ? { ...current, ...updated } : current,
      );
      setName(updated.name);
    } catch (err) {
      setActionError(playlistErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function toggleVisibility() {
    if (!isOwner || !playlist || busy) return;

    setBusy(true);
    setActionError('');

    try {
      const updated = await playlistApi.update(id, {
        is_displayed: !playlist.is_displayed,
      });
      setPlaylist((current) =>
        current ? { ...current, ...updated } : current,
      );
    } catch (err) {
      setActionError(playlistErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function removeSong(itemId: number) {
    if (!isOwner || busy) return;

    setBusy(true);
    setActionError('');

    try {
      await playlistApi.removeSong(id, itemId);
      setRevision((value) => value + 1);
    } catch (err) {
      setActionError(playlistErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function deletePlaylist() {
    if (!isOwner || busy) return;

    setBusy(true);
    setActionError('');

    try {
      await playlistApi.remove(id);
      navigate(paths.playlists, { replace: true });
    } catch (err) {
      setActionError(playlistErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  if (loading) {
    return (
      <section className="playlist-page">
        <Link to={paths.playlists}>Back to playlists</Link>
        <p role="status">Loading playlist...</p>
      </section>
    );
  }

  if (error || !playlist) {
    return (
      <section className="playlist-page">
        <Link to={paths.playlists}>Back to playlists</Link>
        <div className="playlist-panel" role="alert">
          <p>{error || 'Playlist not found.'}</p>
          <button
            className="playlist-button"
            onClick={() => setRevision((value) => value + 1)}
          >
            Try again
          </button>
        </div>
      </section>
    );
  }

  const playableIds = getPlayableSongIds(playlist.items);
  const playableTracks = playlistToTracks(playlist.items);

  const orderedItems = [...playlist.items].sort(
    (a, b) => a.position - b.position,
  );

  return (
    <section className="playlist-page">
      <Link to={paths.playlists}>Back to playlists</Link>

      <header className="playlist-header">
        <span className="playlist-eyebrow">YOUR LIBRARY</span>
        <h1>{playlist.name}</h1>
        <p>Created by {playlist.owner.username}</p>
        <p>
          {playlist.item_count}
          {playlist.item_count === 1 ? ' song' : ' songs'}
          {' · '}
          {playableIds.length} playable
        </p>
      </header>

      <div className="playlist-form-row">
        <button
          className="playlist-button"
          disabled={playableTracks.length === 0}
          onClick={() => player.playTracks(playableTracks)}
        >
          Play playlist
        </button>
        <button
          className="playlist-button"
          disabled={busy}
          onClick={() => setRevision((value) => value + 1)}
        >
          Refresh
        </button>
      </div>

      {playableTracks.length === 0 && (
        <p>No playable songs in this playlist.</p>
      )}

      {isOwner && (
        <div className="playlist-panel">
          <h2>Manage playlist</h2>

          <form className="playlist-form-row" onSubmit={rename}>
            <input
              aria-label="Playlist name"
              value={name}
              required
              maxLength={100}
              disabled={busy}
              onChange={(event) => setName(event.target.value)}
            />
            <button
              className="playlist-button"
              type="submit"
              disabled={
                busy ||
                !name.trim() ||
                name.trim() === playlist.name
              }
            >
              Rename
            </button>
          </form>

          <label className="playlist-toggle">
            <input
              type="checkbox"
              checked={playlist.is_displayed}
              disabled={busy}
              onChange={toggleVisibility}
            />
            Show on my profile
          </label>

          <p>
            {playlist.is_displayed
              ? 'Other signed-in users can view this playlist.'
              : 'Only you can view this playlist.'}
          </p>
        </div>
      )}

      {actionError && <p role="alert">{actionError}</p>}

      <div className="playlist-panel">
        <h2>Songs</h2>

        {orderedItems.length === 0 ? (
          <p>No songs in this playlist yet.</p>
        ) : (
          <ol className="playlist-tracks">
            {orderedItems.map((item) => (
              <li className="playlist-track" key={item.id}>
                <div className="playlist-track-info">
                  <strong>
                    {item.is_playable && item.song
                      ? item.song.title
                      : 'Unavailable song'}
                  </strong>
                  <span>
                    {item.is_playable && item.song
                      ? item.song.artist.username
                      : 'This song cannot be played.'}
                  </span>
                </div>

                {item.is_playable && item.song && (
                  <span>
                    {formatDuration(item.song.duration_seconds)}
                  </span>
                )}

                {isOwner && (
                  <button
                    className="playlist-button"
                    aria-label={`Remove playlist item ${item.id}`}
                    disabled={busy}
                    onClick={() => removeSong(item.id)}
                  >
                    Remove
                  </button>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>

      {isOwner && (
        <div className="playlist-panel">
          {confirmDelete ? (
            <>
              <p>Delete this playlist permanently?</p>
              <div className="playlist-form-row">
                <button
                  className="playlist-button playlist-danger"
                  disabled={busy}
                  onClick={deletePlaylist}
                >
                  Confirm deletion
                </button>
                <button
                  className="playlist-button"
                  disabled={busy}
                  onClick={() => setConfirmDelete(false)}
                >
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <button
              className="playlist-button playlist-danger"
              disabled={busy}
              onClick={() => setConfirmDelete(true)}
            >
              Delete playlist
            </button>
          )}
        </div>
      )}
    </section>
  );
}
