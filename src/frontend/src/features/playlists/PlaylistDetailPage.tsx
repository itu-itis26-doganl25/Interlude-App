import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { links, paths } from '../../app/paths';
import { useSession } from '../../auth/SessionContext';
import { usePlayer } from '../player/PlayerContext';
import { playlistToTracks } from '../player/queue';

import {
  playlistApi,
  playlistErrorMessage,
  getPlayableSongIds,
} from './api';
import type { PlaylistChanges, PlaylistDetail } from './api';
import { SavePlaylistButton } from '../library/SaveButton';
import { LikeHeart } from '../catalogue/LikeHeart';
import { AddSongsDialog } from './AddSongs';
import { CopyLinkButton } from './CopyLinkButton';
import { Icon } from '../../components/Icon';
import { ConfirmDialog, PlaylistCover, PlaylistDetailsDialog } from './PlaylistDialogs';
import type { PlaylistDetailsValues } from './PlaylistDialogs';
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
        <Link to={paths.playlists}>Back to my library</Link>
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
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [actionError, setActionError] = useState('');
  const [revision, setRevision] = useState(0);
  const [dialog, setDialog] = useState<'edit' | 'delete' | 'add' | null>(null);
  const closeDialog = useCallback(() => setDialog(null), []);
  const reload = useCallback(() => setRevision((value) => value + 1), []);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setError('');

    playlistApi.detail(id)
      .then((result) => {
        if (active) setPlaylist(result);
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

  async function saveDetails(values: PlaylistDetailsValues) {
    if (!playlist) return;
    const changes: PlaylistChanges = {};
    if (values.name !== playlist.name) changes.name = values.name;
    if (values.description !== playlist.description) changes.description = values.description;
    if (values.cover) changes.cover = values.cover;
    else if (values.removeCover) changes.remove_cover = true;
    const updated = await playlistApi.update(id, changes);
    setPlaylist((current) => (current ? { ...current, ...updated } : current));
    setDialog(null);
  }

  async function changeVisibility(
    changes: { is_public: boolean } | { is_displayed: boolean },
  ) {
    if (!isOwner || !playlist || busy) return;

    setBusy(true);
    setActionError('');

    try {
      const updated = await playlistApi.update(id, changes);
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
    await playlistApi.remove(id);
    navigate(paths.playlists, { replace: true });
  }

  const songIdsInPlaylist = useMemo(
    () => new Set(playlist?.items.flatMap((item) => (item.song ? [item.song.id] : [])) ?? []),
    [playlist],
  );

  if (loading) {
    return (
      <section className="playlist-page">
        <Link to={paths.playlists}>Back to my library</Link>
        <p role="status">Loading playlist...</p>
      </section>
    );
  }

  if (error || !playlist) {
    return (
      <section className="playlist-page">
        <Link to={paths.playlists}>Back to my library</Link>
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
      <Link to={paths.playlists}>Back to my library</Link>

      <header className="playlist-header playlist-header-with-cover">
        <PlaylistCover src={playlist.cover_url} seed={playlist.id} className="playlist-header-cover" />
        <div className="playlist-header-text">
        <h1>{playlist.name}</h1>
        {playlist.description && (
          <p className="playlist-description">{playlist.description}</p>
        )}
        <p>
          Created by{' '}
          <Link
            className="playlist-link"
            to={isOwner ? paths.profile : links.user(String(playlist.owner.id))}
          >
            {playlist.owner.username}
          </Link>
        </p>
        <p>
          {playlist.item_count}
          {playlist.item_count === 1 ? ' song' : ' songs'}
          {' · '}
          {playableIds.length} playable
        </p>
        </div>
      </header>

      <div className="playlist-form-row">
        <button
          className="round-button round-button-play"
          disabled={playableTracks.length === 0}
          onClick={() => player.playTracks(playableTracks)}
          aria-label="Play playlist"
          data-tooltip="Play"
        >
          <Icon name="play" className="icon-filled" />
        </button>
        <button
          className="round-button"
          disabled={busy}
          onClick={() => setRevision((value) => value + 1)}
          aria-label="Refresh"
          data-tooltip="Refresh"
        >
          <Icon name="refresh" />
        </button>
        {playlist.is_public && <CopyLinkButton playlistId={playlist.id} />}
        {isOwner && (
          <>
            <button
              className="round-button"
              disabled={busy}
              onClick={() => setDialog('add')}
              aria-label="Add songs"
              data-tooltip="Add songs"
            >
              <Icon name="playlist-add" />
            </button>
            <button
              className="round-button"
              disabled={busy}
              onClick={() => setDialog('edit')}
              aria-label="Edit details"
              data-tooltip="Edit details"
            >
              <Icon name="edit" />
            </button>
            <button
              className="round-button round-button-danger"
              disabled={busy}
              onClick={() => setDialog('delete')}
              aria-label="Delete"
              data-tooltip="Delete"
            >
              <Icon name="trash" />
            </button>
            <label
              className="round-button icon-toggle"
              data-tooltip={playlist.is_public
                ? 'Public'
                : 'Private'}
            >
              <input
                type="checkbox"
                checked={playlist.is_public}
                disabled={busy}
                onChange={() => changeVisibility({ is_public: !playlist.is_public })}
              />
              <Icon name="globe" />
              <span className="icon-toggle-label">Public</span>
            </label>
            <label
              className="round-button icon-toggle"
              data-tooltip={!playlist.is_public
                ? 'Show on my profile'
                : playlist.is_displayed
                  ? 'Shown on profile'
                  : 'Show on profile'}
            >
              <input
                type="checkbox"
                checked={playlist.is_displayed}
                disabled={busy || !playlist.is_public}
                onChange={() => changeVisibility({ is_displayed: !playlist.is_displayed })}
              />
              <Icon name="user" />
              <span className="icon-toggle-label">Show on my profile</span>
            </label>
          </>
        )}
        {!isOwner && session.status === 'authenticated' && (
          <SavePlaylistButton playlistId={playlist.id} />
        )}
      </div>

      {dialog === 'edit' && (
        <PlaylistDetailsDialog
          title="Edit details"
          submitLabel="Save"
          busyLabel="Saving..."
          initialName={playlist.name}
          initialDescription={playlist.description}
          initialCoverUrl={playlist.cover_url}
          coverSeed={playlist.id}
          onSubmit={saveDetails}
          onClose={closeDialog}
        />
      )}

      {dialog === 'delete' && (
        <ConfirmDialog
          title="Delete playlist?"
          message={`“${playlist.name}” will be deleted permanently. This can't be undone.`}
          confirmLabel="Delete"
          busyLabel="Deleting..."
          onConfirm={deletePlaylist}
          onClose={closeDialog}
        />
      )}

      {/* Only when it has songs but none can play; an empty playlist says so below. */}
      {playableTracks.length === 0 && orderedItems.length > 0 && (
        <p>No playable songs in this playlist.</p>
      )}

      {dialog === 'add' && (
        <AddSongsDialog
          playlistId={playlist.id}
          songIdsInPlaylist={songIdsInPlaylist}
          onAdded={reload}
          onClose={closeDialog}
        />
      )}

      {actionError && <p role="alert">{actionError}</p>}

      <div className="playlist-panel">
        {orderedItems.length === 0 ? (
          <p>No songs in this playlist yet.</p>
        ) : (
          <ol className="playlist-tracks">
            {orderedItems.map((item) => (
              <li className="playlist-track" key={item.id}>
                <div className="playlist-track-info">
                  <strong title={item.is_playable ? item.song?.title : undefined}>
                    {item.is_playable && item.song
                      ? (
                        <Link className="playlist-link" to={links.track(String(item.song.id))}>
                          {item.song.title}
                        </Link>
                      )
                      : 'Unavailable song'}
                  </strong>
                  <span>
                    {item.is_playable && item.song
                      ? (
                        <Link
                          className="playlist-link"
                          to={links.musician(String(item.song.artist.id))}
                        >
                          {item.song.artist.username}
                        </Link>
                      )
                      : 'This song cannot be played.'}
                  </span>
                </div>

                {item.is_playable && item.song && (
                  <>
                    <LikeHeart
                      songId={item.song.id}
                      title={item.song.title}
                      liked={item.song.is_liked}
                    />
                    <span>
                      {formatDuration(item.song.duration_seconds)}
                    </span>
                  </>
                )}

                {isOwner && (
                  <button
                    className="round-button round-button-sm round-button-remove"
                    aria-label={`Remove playlist item ${item.id}`}
                    data-tooltip="Remove"
                    disabled={busy}
                    onClick={() => removeSong(item.id)}
                  >
                    <Icon name="close" />
                  </button>
                )}
              </li>
            ))}
          </ol>
        )}
      </div>

    </section>
  );
}
