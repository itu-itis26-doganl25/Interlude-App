// Owner: A (Şevval). Create or edit an album in a pop-up (Studio and the song form).
import { useEffect, useRef, useState } from 'react';
import type { FormEvent } from 'react';
import type { Album } from '../catalogue/api';
import { DialogShell } from '../playlists/PlaylistDialogs';
import { IMAGE_EXTENSIONS, MAX_IMAGE_MB, TITLE_MAX, fieldErrors, studioApi, studioErrorMessage } from './api';
import { CoverPreview, FilePicker } from './StudioFields';
import './studio.css';

export function AlbumDialog({ album, onSaved, onClose }: {
  /** The album to edit; leave out to create one. */
  album?: Album;
  onSaved: (album: Album) => void;
  onClose: () => void;
}) {
  const [title, setTitle] = useState(album?.title ?? '');
  const [description, setDescription] = useState(album?.description ?? '');
  const [releaseDate, setReleaseDate] = useState(album?.release_date ?? '');
  const [cover, setCover] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState(false);
  const titleRef = useRef<HTMLInputElement>(null);

  useEffect(() => titleRef.current?.focus(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!title.trim()) {
      setErrors({ title: 'Give the album a title.' });
      return;
    }
    setBusy(true);
    setErrors({});
    setFormError('');
    const input = { title, description, releaseDate, cover };
    try {
      const saved = album
        ? await studioApi.updateAlbum(album.id, input)
        : await studioApi.createAlbum(input);
      onSaved(saved);
    } catch (err) {
      const fields = fieldErrors(err);
      setErrors(fields);
      const known = ['title', 'description', 'release_date', 'cover'];
      const other = Object.entries(fields).filter(([name]) => !known.includes(name));
      setFormError(other.length ? other.map(([, message]) => message).join(' ') : studioErrorMessage(err));
      setBusy(false);
    }
  }

  return (
    <DialogShell
      title={album ? 'Edit album' : 'New album'}
      titleId="studio-album-dialog-title"
      onClose={onClose}
      wide
    >
      <form className="studio-album-form" onSubmit={submit} noValidate>
        <div className="studio-album-cover">
          <CoverPreview file={cover} current={album?.cover ?? null} icon="disc" />
          <FilePicker
            label="Album cover"
            kind="image"
            accept={IMAGE_EXTENSIONS.map((ext) => `.${ext}`).join(',')}
            file={cover}
            hint={`Optional. JPG, PNG or WEBP, up to ${MAX_IMAGE_MB} MB.`}
            error={errors.cover}
            disabled={busy}
            onChange={setCover}
          />
        </div>

        <div className="studio-fields">
          <label className="studio-field">
            <span>Title</span>
            <input
              ref={titleRef}
              value={title}
              maxLength={TITLE_MAX}
              disabled={busy}
              aria-invalid={Boolean(errors.title)}
              onChange={(event) => setTitle(event.target.value)}
            />
            {errors.title && <span className="studio-field-error" role="alert">{errors.title}</span>}
          </label>

          <label className="studio-field">
            <span>Release date <small>(optional)</small></span>
            <input
              type="date"
              value={releaseDate}
              disabled={busy}
              onChange={(event) => setReleaseDate(event.target.value)}
            />
            {errors.release_date && (
              <span className="studio-field-error" role="alert">{errors.release_date}</span>
            )}
          </label>

          <label className="studio-field">
            <span>Description <small>(optional)</small></span>
            <textarea
              rows={4}
              value={description}
              disabled={busy}
              onChange={(event) => setDescription(event.target.value)}
            />
            {errors.description && (
              <span className="studio-field-error" role="alert">{errors.description}</span>
            )}
          </label>
        </div>

        {formError && <p className="studio-form-error" role="alert">{formError}</p>}

        <div className="playlist-dialog-actions">
          <button type="button" className="playlist-button" onClick={onClose}>Cancel</button>
          <button type="submit" className="playlist-button playlist-button-primary" disabled={busy}>
            {busy ? 'Saving...' : album ? 'Save' : 'Create album'}
          </button>
        </div>
      </form>
    </DialogShell>
  );
}
