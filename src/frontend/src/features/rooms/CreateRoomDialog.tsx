// Owner: D (Kağan Temur). Pop-up for creating a room, opened from "Listening rooms".
// Same look and behaviour as "Create a playlist" (playlists/PlaylistDialogs.tsx).
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { links } from '../../app/paths';
import { Icon } from '../../components/Icon';
import { DialogShell } from '../playlists/PlaylistDialogs';
import { ROOM_DESCRIPTION_MAX_LENGTH, roomsApi } from './api';

/** On success it opens the new room. */
export function CreateRoomDialog({ onClose }: { onClose: () => void }) {
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [isPrivate, setIsPrivate] = useState(false);
  const [autoApprove, setAutoApprove] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    // On touch-size screens don't open the keyboard before the user is ready.
    if (window.innerWidth > 620) inputRef.current?.focus({ preventScroll: true });
    else inputRef.current?.closest('[role="dialog"]')?.querySelector<HTMLButtonElement>('.playlist-dialog-close')?.focus({ preventScroll: true });
  }, []);

  const trimmed = name.trim();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmed || busy) return;
    setBusy(true);
    setError('');
    try {
      const room = await roomsApi.create(trimmed, isPrivate, autoApprove, description.trim());
      navigate(links.room(String(room.id)));
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to create room.');
      setBusy(false);
    }
  }

  return (
    <DialogShell title="Create a room" titleId="create-room-dialog-title" onClose={onClose} compact>
      <form className="playlist-dialog-form room-create-form" onSubmit={submit}>
        <span className="playlist-art playlist-dialog-art room-dialog-art" aria-hidden="true">
          <Icon name="rooms" width="36" height="36" />
        </span>
        <div className="playlist-dialog-fields">
          <input
            ref={inputRef}
            aria-label="Room name"
            placeholder="Friday night listening"
            value={name}
            maxLength={100}
            required
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
          <div className="room-dialog-description">
            <textarea
              aria-label="Description (optional)"
              placeholder="Description (optional)"
              value={description}
              rows={2}
              maxLength={ROOM_DESCRIPTION_MAX_LENGTH}
              disabled={busy}
              onChange={(event) => setDescription(event.target.value)}
            />
            <small aria-hidden="true">
              {description.length}/{ROOM_DESCRIPTION_MAX_LENGTH}
            </small>
          </div>
          <label className="room-dialog-option">
            <input
              type="checkbox"
              checked={isPrivate}
              disabled={busy}
              onChange={(event) => setIsPrivate(event.target.checked)}
            />
            Private room
          </label>
          <p>
            {isPrivate
              ? 'Only people with your invite link can join.'
              : 'Anyone can find and join it from Listening rooms.'}
          </p>
          {isPrivate && (
            <>
              <label className="room-dialog-option">
                <input
                  type="checkbox"
                  checked={autoApprove}
                  disabled={busy}
                  onChange={(event) => setAutoApprove(event.target.checked)}
                />
                Auto-approve join requests
              </label>
              {!autoApprove && <p>You approve each person before they join.</p>}
            </>
          )}
          {error && <p role="alert" className="playlist-dialog-error">{error}</p>}
        </div>
        <div className="playlist-dialog-actions">
          <button type="button" className="playlist-button" onClick={onClose}>Cancel</button>
          <button
            type="submit"
            className="playlist-button playlist-button-primary"
            disabled={!trimmed || busy}
          >
            {busy ? 'Creating...' : 'Create'}
          </button>
        </div>
      </form>
    </DialogShell>
  );
}
