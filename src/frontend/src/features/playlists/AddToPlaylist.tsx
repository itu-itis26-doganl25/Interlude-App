import { useCallback, useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { allPages, MAX_PAGE_SIZE } from '../../lib/api/allPages';
import { playlistApi, playlistErrorMessage } from './api';
import type { Playlist } from './api';
import { DialogShell } from './PlaylistDialogs';
import './playlists.css';

interface PickerButtonProps {
  disabled?: boolean;
  /** Button style (default: the playlist pages' text button). */
  className?: string;
  /** Show this icon instead of the text (the label stays for screen readers). */
  icon?: ReactNode;
  /** Explanation shown on hover. */
  tooltip?: string;
}

export interface AddToPlaylistProps extends PickerButtonProps {
  songId: number;
}

export function AddToPlaylist({ songId, ...button }: AddToPlaylistProps) {
  return (
    <PickerButton
      key={songId}
      label="Add to playlist"
      submitLabel="Add song"
      add={async (playlistId) => {
        await playlistApi.addSong(playlistId, songId);
        return 'Song added to playlist.';
      }}
      {...button}
    />
  );
}

/** Contributor: A (Şevval). Adds every song of an album to one of your playlists. */
export function AddAlbumToPlaylist({ albumId, ...button }: PickerButtonProps & { albumId: number }) {
  return (
    <PickerButton
      key={albumId}
      label="Add album to playlist"
      submitLabel="Add album"
      add={async (playlistId) => {
        const { added, skipped } = await playlistApi.addAlbum(playlistId, albumId);
        const songs = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;
        if (added.length === 0) return 'All of this album’s songs are already in that playlist.';
        return skipped
          ? `Added ${songs(added.length)}; ${skipped} already in the playlist.`
          : `Added ${songs(added.length)} to the playlist.`;
      }}
      {...button}
    />
  );
}

/** The button and the pop-up it opens: the same one everywhere in the app. */
function PickerButton({
  label, submitLabel, add, disabled = false, className = 'playlist-button', icon, tooltip,
}: PickerButtonProps & {
  /** The button's name and the pop-up's title. */
  label: string;
  submitLabel: string;
  add: (playlistId: number) => Promise<string>;
}) {
  const [open, setOpen] = useState(false);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const close = useCallback(() => {
    setOpen(false);
    buttonRef.current?.focus();
  }, []);

  return (
    <>
      <button
        ref={buttonRef}
        className={className}
        type="button"
        disabled={disabled}
        aria-haspopup="dialog"
        aria-expanded={open && !disabled}
        onClick={() => setOpen(true)}
        aria-label={icon ? label : undefined}
        data-tooltip={tooltip}
      >
        {icon ?? label}
      </button>

      {/* In document.body: inside a row, the player bar or an animated page section it would
          be placed against that element instead of the window. */}
      {open && !disabled && createPortal(
        <DialogShell title={label} titleId="playlist-picker-title" onClose={close}>
          <PlaylistPicker submitLabel={submitLabel} add={add} onClose={close} />
        </DialogShell>,
        document.body,
      )}
    </>
  );
}

/** Lists all your playlists; `add` does the adding and returns the message to show. */
function PlaylistPicker({ submitLabel, add, onClose }: {
  submitLabel: string;
  add: (playlistId: number) => Promise<string>;
  onClose: () => void;
}) {
  const [playlists, setPlaylists] = useState<Playlist[] | null>(null);
  const [revision, setRevision] = useState(0);
  const [selected, setSelected] = useState<number | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [showCreate, setShowCreate] = useState(false);
  const [name, setName] = useState('');
  const [creating, setCreating] = useState(false);
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [feedback, setFeedback] = useState('');
  /** Set once "Create and add" has done both steps: there is nothing left to choose. */
  const [createdMessage, setCreatedMessage] = useState('');
  const rootRef = useRef<HTMLDivElement>(null);

  // Take the keyboard into the pop-up.
  useEffect(() => rootRef.current?.focus(), []);

  useEffect(() => {
    let active = true;

    setLoading(true);
    setLoadError('');

    allPages((page) => playlistApi.list(page, MAX_PAGE_SIZE))
      .then((result) => {
        if (active) setPlaylists(result);
      })
      .catch((err: unknown) => {
        if (active) setLoadError(playlistErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [revision]);

  async function submit() {
    if (selected === null || busy || creating) return;

    setBusy(true);
    setError('');
    setFeedback('');

    try {
      setFeedback(await add(selected));
    } catch (err) {
      setError(playlistErrorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function createAndAdd() {
    const trimmedName = name.trim();
    if (!trimmedName || busy || creating) return;

    setCreating(true);
    setError('');
    setFeedback('');

    let created = false;

    try {
      const playlist = await playlistApi.create(trimmedName);
      created = true;

      setPlaylists((current) => [
        playlist,
        ...(current ?? []).filter((item) => item.id !== playlist.id),
      ]);
      setSelected(playlist.id);
      setName('');
      setShowCreate(false);

      const message = await add(playlist.id);
      setCreatedMessage(`Playlist created. ${message}`);
    } catch (err) {
      const message = playlistErrorMessage(err);
      setError(created ? `Playlist created, but adding failed. ${message}` : message);
    } finally {
      setCreating(false);
    }
  }

  // Showing the list again here looked like the song still had to be added, and
  // adding it a second time failed with "already in the playlist".
  if (createdMessage) {
    return (
      <div className="playlist-picker">
        <p role="status">{createdMessage}</p>
        <button
          className="playlist-button playlist-button-primary"
          type="button"
          autoFocus
          onClick={onClose}
        >
          Done
        </button>
      </div>
    );
  }

  return (
    <div className="playlist-picker" ref={rootRef} tabIndex={-1}>
      {loading ? (
        <p role="status">Loading playlists...</p>
      ) : loadError ? (
        <div className="playlist-picker-error" role="alert">
          <p>{loadError}</p>
          <button
            className="playlist-button"
            type="button"
            onClick={() => setRevision((value) => value + 1)}
          >
            Try again
          </button>
        </div>
      ) : playlists?.length ? (
        <>
          <fieldset className="playlist-picker-list" disabled={busy || creating}>
            <legend>Choose a playlist</legend>
            <div className="playlist-picker-options">
              {playlists.map((playlist) => (
                <label key={playlist.id} className="playlist-picker-option" title={playlist.name}>
                  <input
                    type="radio"
                    name="playlist"
                    value={playlist.id}
                    checked={selected === playlist.id}
                    onChange={() => {
                      setSelected(playlist.id);
                      setFeedback('');
                      setError('');
                    }}
                  />
                  <span>{playlist.name}</span>
                </label>
              ))}
            </div>
          </fieldset>

          <button
            className="playlist-button playlist-button-primary"
            type="button"
            disabled={selected === null || busy || creating}
            onClick={submit}
          >
            {busy ? 'Adding...' : submitLabel}
          </button>
        </>
      ) : (
        <p>Create a playlist first.</p>
      )}

      {error && <p role="alert">{error}</p>}
      {feedback && <p role="status">{feedback}</p>}

      {!loading && playlists && (
        <div className="playlist-picker-create">
          {showCreate ? (
            <>
              <label>
                New playlist name
                <input
                  type="text"
                  value={name}
                  maxLength={100}
                  disabled={creating}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="My new playlist"
                />
              </label>

              <div className="playlist-picker-create-actions">
                <button
                  className="playlist-button"
                  type="button"
                  disabled={!name.trim() || busy || creating}
                  onClick={() => void createAndAdd()}
                >
                  {creating ? 'Creating...' : 'Create and add'}
                </button>

                <button
                  className="playlist-button"
                  type="button"
                  disabled={creating}
                  onClick={() => setShowCreate(false)}
                >
                  Cancel
                </button>
              </div>
            </>
          ) : (
            <button
              className="playlist-button"
              type="button"
              disabled={busy || creating}
              onClick={() => setShowCreate(true)}
            >
              + Create new playlist
            </button>
          )}
        </div>
      )}
    </div>
  );
}
