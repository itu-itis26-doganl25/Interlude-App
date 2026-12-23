// Pop-ups of the playlist pages: create, edit details and delete share one look.
import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent, FormEvent, ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../components/Icon';
import { coverPlaceholderClass } from '../rooms/gradientCut';
import { playlistErrorMessage } from './api';
import './playlists.css';

/** Backdrop + panel. Esc, the × button or a click outside call `onClose`. */
export function DialogShell({ title, titleId, onClose, children, wide = false, compact = false }: {
  title: string;
  titleId: string;
  onClose: () => void;
  children: ReactNode;
  /** A wider panel, for lists (Add songs). */
  wide?: boolean;
  /** Compact room form on narrow browsers. */
  compact?: boolean;
}) {
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      if (event.key === 'Escape') onClose();
    }
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);

  const backdropRef = useRef<HTMLDivElement>(null);
  // A phone keyboard can reduce the visual viewport without changing 100dvh.
  // Keep the dialog fully within the visible area; all form fields remain scrollable.
  useEffect(() => {
    const viewport = window.visualViewport;
    if (!viewport) return;
    const fit = () => {
      const backdrop = backdropRef.current;
      if (!backdrop) return;
      backdrop.style.setProperty('--dialog-viewport-height', `${viewport.height}px`);
      backdrop.style.setProperty('--dialog-viewport-top', `${viewport.offsetTop}px`);
    };
    fit();
    viewport.addEventListener('resize', fit);
    viewport.addEventListener('scroll', fit);
    return () => {
      viewport.removeEventListener('resize', fit);
      viewport.removeEventListener('scroll', fit);
    };
  }, []);

  return createPortal(
    <div
      ref={backdropRef}
      className={`playlist-dialog-backdrop${compact ? ' playlist-dialog-backdrop-compact' : ''}`}
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className={`playlist-dialog${wide ? ' playlist-dialog-wide' : ''}${compact ? ' playlist-dialog-compact' : ''}`}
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
    </div>, document.body,
  );
}

export interface PlaylistDetailsValues {
  name: string;
  description: string;
  /** A newly chosen picture, or null to keep the current one. */
  cover: File | null;
  /** True when the user removed the current picture. */
  removeCover: boolean;
}

const DESCRIPTION_MAX = 200;

/** The description is one paragraph: line breaks become spaces. */
function oneLine(text: string): string {
  return text.replace(/[\r\n]+/g, ' ');
}

/**
 * Name, description and cover picture (create and edit). `onSubmit` throws on
 * failure: the error is shown in the pop-up and what was typed is kept.
 */
export function PlaylistDetailsDialog({
  title, submitLabel, busyLabel, initialName = '', initialDescription = '',
  initialCoverUrl = null, coverSeed, note, onSubmit, onClose,
}: {
  title: string;
  submitLabel: string;
  busyLabel: string;
  initialName?: string;
  initialDescription?: string;
  initialCoverUrl?: string | null;
  /** The playlist's id, for the same colour as its cover elsewhere; a new one has none yet. */
  coverSeed?: number;
  note?: string;
  onSubmit: (values: PlaylistDetailsValues) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(initialName);
  const [description, setDescription] = useState(initialDescription);
  const [cover, setCover] = useState<File | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const [removeCover, setRemoveCover] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    inputRef.current?.focus();
    inputRef.current?.select();
  }, []);

  // Free the preview's memory when it is replaced or the pop-up closes.
  useEffect(() => () => {
    if (preview) URL.revokeObjectURL(preview);
  }, [preview]);

  const trimmed = name.trim();
  const trimmedDescription = description.trim().replace(/\s+/g, ' ');
  const editing = initialName !== '';
  const shownCover = preview ?? (removeCover ? null : initialCoverUrl);
  const unchanged = editing
    && trimmed === initialName
    && trimmedDescription === initialDescription
    && !cover
    && !removeCover;

  function chooseCover(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = ''; // choosing the same file again still fires
    if (!file) return;
    setCover(file);
    setRemoveCover(false);
    setPreview(URL.createObjectURL(file));
  }

  function clearCover() {
    setCover(null);
    setPreview(null);
    setRemoveCover(initialCoverUrl !== null);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!trimmed || unchanged || busy) return;
    setBusy(true);
    setError('');
    try {
      await onSubmit({ name: trimmed, description: trimmedDescription, cover, removeCover });
    } catch (err) {
      setError(playlistErrorMessage(err));
      setBusy(false);
    }
  }

  return (
    <DialogShell title={title} titleId="playlist-details-dialog-title" onClose={onClose}>
      <form className="playlist-dialog-form" onSubmit={submit}>
        <div className="playlist-cover-picker">
          <button
            type="button"
            className={`playlist-art playlist-dialog-art playlist-cover-button${
              shownCover ? '' : ` ${coverPlaceholderClass(coverSeed)}`}`}
            aria-label={shownCover ? 'Change cover picture' : 'Choose cover picture'}
            disabled={busy}
            onClick={() => fileRef.current?.click()}
          >
            {shownCover ? <img src={shownCover} alt="" /> : <Icon name="music" aria-hidden="true" />}
            <span className="playlist-cover-hint" aria-hidden="true">
              {shownCover ? 'Change' : 'Add cover'}
            </span>
          </button>
          {shownCover && (
            <button type="button" className="playlist-cover-remove" disabled={busy} onClick={clearCover}>
              Remove cover
            </button>
          )}
          <input
            ref={fileRef}
            type="file"
            accept="image/jpeg,image/png,image/webp"
            aria-label="Cover picture"
            hidden
            onChange={chooseCover}
          />
        </div>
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
          <textarea
            aria-label="Description"
            placeholder="Add an optional description"
            value={description}
            maxLength={DESCRIPTION_MAX}
            rows={3}
            disabled={busy}
            onChange={(event) => setDescription(oneLine(event.target.value))}
            onKeyDown={(event) => {
              // Enter saves instead of starting a new line.
              if (event.key === 'Enter') {
                event.preventDefault();
                event.currentTarget.form?.requestSubmit();
              }
            }}
          />
          <span className="playlist-dialog-count" aria-hidden="true">
            {description.length}/{DESCRIPTION_MAX}
          </span>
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

/**
 * A playlist's cover picture. Without one (or when it fails to load) it is the note icon on
 * one of the coloured lights songs and albums use, picked by `seed` (the playlist's id).
 */
export function PlaylistCover({ src, seed, className = '' }: {
  src: string | null;
  seed: number;
  className?: string;
}) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const show = src && failedSrc !== src;
  return (
    <span
      className={`playlist-art ${show ? '' : coverPlaceholderClass(seed)} ${className}`.trim()}
      aria-hidden="true"
    >
      {show
        ? <img src={src} alt="" loading="lazy" onError={() => setFailedSrc(src)} />
        : <Icon name="music" />}
    </span>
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
