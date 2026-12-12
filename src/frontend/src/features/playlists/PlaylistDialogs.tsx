// Pop-ups of the playlist pages: create, rename and delete share one look.
import { useEffect, useRef, useState } from 'react';
import type { FormEvent, ReactNode } from 'react';
import { playlistErrorMessage } from './api';
import './playlists.css';

/** Backdrop + panel. Esc, the × button or a click outside call `onClose`. */
export function DialogShell({ title, titleId, onClose, children, wide = false }: {
  title: string;
  titleId: string;
  onClose: () => void;
  children: ReactNode;
  /** A wider panel, for lists (Add songs). */
  wide?: boolean;
}) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="playlist-dialog-backdrop"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`playlist-dialog${wide ? ' playlist-dialog-wide' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
      >
        <div className="playlist-dialog-header">
          <h2 id={titleId}>{title}</h2>
          <button type="button" className="playlist-dialog-close" aria-label="Close" onClick={onClose}>
            ×
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Asks for a playlist name (create and rename). `onSubmit` throws on failure:
 * the error is shown in the pop-up and the typed name is kept.
 */
export function PlaylistNameDialog({ title, submitLabel, busyLabel, initialName = '', note, onSubmit, onClose }: {
  title: string;
  submitLabel: string;
  busyLabel: string;
  initialName?: string;
  note?: string;
  onSubmit: (name: string) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  const trimmed = name.trim();
  const unchanged = initialName !== '' && trimmed === initialName;

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmed || unchanged || busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit(trimmed);
    } catch (err) {
      setError(playlistErrorMessage(err));
      setBusy(false);
    }
  }

  return (
    <DialogShell title={title} titleId="playlist-name-dialog-title" onClose={onClose}>
      <form className="playlist-dialog-form" onSubmit={submit}>
        <span className="playlist-art playlist-dialog-art" aria-hidden="true">♫</span>
        <div className="playlist-dialog-fields">
          <input
            ref={inputRef}
            aria-label="Playlist name"
            placeholder="My new playlist"
            value={name}
            maxLength={100}
            required
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
          {note && <p>{note}</p>}
          {error && <p role="alert" className="playlist-dialog-error">{error}</p>}
        </div>
        <div className="playlist-dialog-actions">
          <button type="button" className="playlist-button" onClick={onClose}>Cancel</button>
          <button
            type="submit"
            className="playlist-button playlist-button-primary"
            disabled={!trimmed || unchanged || busy}
          >
            {busy ? busyLabel : submitLabel}
          </button>
        </div>
      </form>
    </DialogShell>
  );
}

/** "Are you sure?" pop-up for deleting. `onConfirm` throws on failure. */
export function ConfirmDialog({ title, message, confirmLabel, busyLabel, onConfirm, onClose }: {
  title: string;
  message: string;
  confirmLabel: string;
  busyLabel: string;
  onConfirm: () => Promise<void>;
  onClose: () => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const cancelRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    cancelRef.current?.focus(); // the safe choice is the default one
  }, []);

  async function confirm() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      await onConfirm();
    } catch (err) {
      setError(playlistErrorMessage(err));
      setBusy(false);
    }
  }

  return (
    <DialogShell title={title} titleId="playlist-confirm-dialog-title" onClose={onClose}>
      <p>{message}</p>
      {error && <p role="alert" className="playlist-dialog-error">{error}</p>}
      <div className="playlist-dialog-actions">
        <button ref={cancelRef} type="button" className="playlist-button" onClick={onClose}>
          Cancel
        </button>
        <button type="button" className="playlist-button playlist-danger" disabled={busy} onClick={confirm}>
          {busy ? busyLabel : confirmLabel}
        </button>
      </div>
    </DialogShell>
  );
}
