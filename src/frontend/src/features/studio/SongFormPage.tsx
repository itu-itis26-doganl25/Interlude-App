// Owner: A (Şevval). Upload a song, or edit one (WBS-6.1 media upload).
import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { paths } from '../../app/paths';
import { catalogueApi } from '../catalogue/api';
import type { Album } from '../catalogue/api';
import '../catalogue/catalogue.css';
import { AlbumDialog } from './AlbumDialog';
import {
  AUDIO_EXTENSIONS, IMAGE_EXTENSIONS, MAX_AUDIO_MB, MAX_GENRES, MAX_IMAGE_MB, TITLE_MAX,
  fieldErrors, studioApi, studioErrorMessage, titleFromFileName,
} from './api';
import type { StudioSong } from './api';
import { CoverPreview, FilePicker, GenrePicker } from './StudioFields';
import './studio.css';

type Loaded = { albums: Album[]; genres: string[]; song: StudioSong | null };

/** Loads what the form needs (your albums, the genre list, the song when editing), then shows it. */
export function SongFormPage({ editing = false }: { editing?: boolean }) {
  const { songId } = useParams();
  const id = Number(songId);
  const [loaded, setLoaded] = useState<Loaded | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setError('');
    setLoaded(null);
    if (editing && !(Number.isSafeInteger(id) && id > 0)) {
      setError('This song no longer exists.');
      return undefined;
    }
    Promise.all([
      studioApi.myAlbums(),
      // Only suggestions: the form works without them.
      // The fixed genre list; without it the form still works, minus genres.
      catalogueApi.allGenres()
        .then((list) => list.map((genre) => genre.name))
        .catch(() => [] as string[]),
      editing ? studioApi.song(id) : Promise.resolve(null),
    ])
      .then(([albums, genres, song]) => {
        if (active) setLoaded({ albums: albums.results, genres, song });
      })
      .catch((err: unknown) => {
        if (active) setError(studioErrorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [editing, id, attempt]);

  return (
    <section className="page-container studio-page" aria-label={editing ? 'Edit song' : 'Upload a song'}>
      <div className="page-eyebrow"><span className="eyebrow-line" />STUDIO</div>
      <h1 className="page-heading">{editing ? 'Edit song' : 'Upload a song'}</h1>
      <p className="page-lede">
        {editing
          ? 'Change the details, replace the audio or cover, or publish it.'
          : 'Add the audio and the details. Save it as a draft or publish it straight away.'}
      </p>

      {error ? (
        <div className="playlist-panel" role="alert">
          <p>{error}</p>
          <div className="studio-actions">
            <button type="button" className="playlist-button" onClick={() => setAttempt((n) => n + 1)}>
              Try again
            </button>
            <Link className="playlist-button" to={paths.studio}>Back to Studio</Link>
          </div>
        </div>
      ) : !loaded ? (
        <p role="status">Loading...</p>
      ) : (
        <SongForm key={loaded.song?.id ?? 'new'} {...loaded} />
      )}
    </section>
  );
}

function SongForm({ albums: initialAlbums, genres, song }: Loaded) {
  const navigate = useNavigate();
  const editing = song !== null;
  const [albums, setAlbums] = useState(initialAlbums);
  const [title, setTitle] = useState(song?.title ?? '');
  const [albumId, setAlbumId] = useState(song?.album ? String(song.album) : '');
  const [trackNumber, setTrackNumber] = useState(song?.track_number ? String(song.track_number) : '');
  const [chosenGenres, setChosenGenres] = useState<string[]>(song?.genres ?? []);
  // A song's genres are on the list, but keep them even if the list failed to load.
  const genreOptions = [...new Set([...genres, ...(song?.genres ?? [])])];
  const [audio, setAudio] = useState<File | null>(null);
  const [cover, setCover] = useState<File | null>(null);
  const [rights, setRights] = useState(song?.rights_confirmed ?? false);
  const [published, setPublished] = useState(song?.is_published ?? false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState('');
  const [busy, setBusy] = useState<'draft' | 'publish' | 'save' | null>(null);
  const [albumDialog, setAlbumDialog] = useState(false);

  function clearError(...names: string[]) {
    setErrors((current) => {
      const next = { ...current };
      for (const name of names) delete next[name];
      return next;
    });
  }

  function chooseAudio(file: File | null) {
    setAudio(file);
    clearError('audio_file');
    // A starting title from the file name; never overwrites a typed one.
    if (file && !title.trim()) setTitle(titleFromFileName(file.name));
  }

  function check(publish: boolean): Record<string, string> {
    const found: Record<string, string> = {};
    if (!editing && !audio) found.audio_file = 'Choose an audio file.';
    if (!title.trim()) found.title = 'Give the song a title.';
    const track = Number(trackNumber);
    if (albumId && trackNumber && !(Number.isInteger(track) && track >= 1 && track <= 999)) {
      found.track_number = 'Use a whole number from 1 to 999.';
    }
    if (publish && !rights) found.rights_confirmed = 'Confirm you hold the rights before publishing.';
    return found;
  }

  async function submit(publish: boolean, action: 'draft' | 'publish' | 'save') {
    if (busy) return;
    const found = check(publish);
    setErrors(found);
    setFormError('');
    if (Object.keys(found).length) return;

    setBusy(action);
    const input = {
      title,
      albumId: albumId ? Number(albumId) : null,
      trackNumber: trackNumber ? Number(trackNumber) : null,
      genres: chosenGenres,
      rightsConfirmed: rights,
      publish,
      audio,
      cover,
    };
    try {
      const saved = song
        ? await studioApi.updateSong(song.id, input)
        : await studioApi.uploadSong(input);
      const notice = song
        ? `Saved “${saved.title}”.`
        : saved.is_published
          ? `Uploaded and published “${saved.title}”.`
          : `Uploaded “${saved.title}” as a draft. Only you can see it until you publish it.`;
      navigate(paths.studio, { state: { notice } });
    } catch (err) {
      const fields = fieldErrors(err);
      setErrors(fields);
      const known = ['title', 'album', 'track_number', 'genres', 'audio_file', 'cover', 'rights_confirmed'];
      const other = Object.entries(fields).filter(([name]) => !known.includes(name));
      setFormError(other.length ? other.map(([, message]) => message).join(' ') : studioErrorMessage(err));
      setBusy(null);
    }
  }

  function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editing) void submit(published, 'save');
    else void submit(true, 'publish');
  }

  const disabled = busy !== null;
  const fieldError = (name: string) => errors[name] && (
    <span className="studio-field-error" role="alert">{errors[name]}</span>
  );

  return (
    <>
      <form className="playlist-panel studio-form" onSubmit={onSubmit} noValidate>
        <div className="studio-form-media">
          <div className="studio-form-block">
            <h2>Audio</h2>
            <FilePicker
              label="Audio file"
              kind="audio"
              accept={[...AUDIO_EXTENSIONS.map((ext) => `.${ext}`), 'audio/*'].join(',')}
              file={audio}
              hint={editing
                ? 'The current audio is kept unless you choose a new file.'
                : `MP3, WAV, OGG, FLAC or M4A, up to ${MAX_AUDIO_MB} MB.`}
              error={errors.audio_file}
              disabled={disabled}
              onChange={chooseAudio}
            />
          </div>

          <div className="studio-form-block">
            <h2>Cover</h2>
            <div className="studio-cover-row">
              <CoverPreview file={cover} current={song?.cover ?? null} />
              <FilePicker
                label="Cover image"
                kind="image"
                accept={IMAGE_EXTENSIONS.map((ext) => `.${ext}`).join(',')}
                file={cover}
                hint={`Optional. JPG, PNG or WEBP, up to ${MAX_IMAGE_MB} MB. Without one, the album cover is used.`}
                error={errors.cover}
                disabled={disabled}
                onChange={(file) => {
                  setCover(file);
                  clearError('cover');
                }}
              />
            </div>
          </div>
        </div>

        <div className="studio-fields">
          <h2>Details</h2>
          <label className="studio-field">
            <span>Title</span>
            <input
              value={title}
              maxLength={TITLE_MAX}
              disabled={disabled}
              aria-invalid={Boolean(errors.title)}
              onChange={(event) => {
                setTitle(event.target.value);
                clearError('title');
              }}
            />
            {fieldError('title')}
          </label>

          <div className="studio-field-row">
            <label className="studio-field">
              <span>Album</span>
              <select
                value={albumId}
                disabled={disabled}
                onChange={(event) => {
                  setAlbumId(event.target.value);
                  clearError('album', 'track_number');
                }}
              >
                <option value="">No album (single)</option>
                {albums.map((album) => (
                  <option key={album.id} value={album.id}>{album.title}</option>
                ))}
              </select>
              {fieldError('album')}
            </label>
            <button
              type="button"
              className="playlist-button studio-new-album"
              disabled={disabled}
              onClick={() => setAlbumDialog(true)}
            >
              New album
            </button>
          </div>

          {albumId && (
            <label className="studio-field studio-field-narrow">
              <span>Track number <small>(optional)</small></span>
              <input
                type="number"
                min={1}
                max={999}
                inputMode="numeric"
                value={trackNumber}
                disabled={disabled}
                aria-invalid={Boolean(errors.track_number)}
                onChange={(event) => {
                  setTrackNumber(event.target.value);
                  clearError('track_number');
                }}
              />
              {fieldError('track_number')}
            </label>
          )}

          <GenrePicker
            options={genreOptions}
            value={chosenGenres}
            max={MAX_GENRES}
            error={errors.genres}
            disabled={disabled}
            onChange={(next) => {
              setChosenGenres(next);
              clearError('genres');
            }}
          />

          <label className="studio-check">
            <input
              type="checkbox"
              checked={rights}
              disabled={disabled}
              onChange={(event) => {
                setRights(event.target.checked);
                clearError('rights_confirmed');
              }}
            />
            <span>I own this song or have permission to share it. Needed to publish.</span>
          </label>
          {fieldError('rights_confirmed')}

          {editing && (
            <label className="studio-check">
              <input
                type="checkbox"
                checked={published}
                disabled={disabled}
                onChange={(event) => {
                  setPublished(event.target.checked);
                  clearError('rights_confirmed', 'is_published');
                }}
              />
              <span>Published: anyone can find and play it. Untick to keep it as a draft only you can see.</span>
            </label>
          )}
        </div>

        {formError && <p className="studio-form-error" role="alert">{formError}</p>}
        {busy && audio && (
          <p className="studio-note" role="status">Uploading... large files can take a minute.</p>
        )}

        <div className="studio-actions studio-form-actions">
          <Link className="playlist-button" to={paths.studio}>Cancel</Link>
          {editing ? (
            <button type="submit" className="playlist-button playlist-button-primary" disabled={disabled}>
              {busy ? 'Saving...' : 'Save changes'}
            </button>
          ) : (
            <>
              <button
                type="button"
                className="playlist-button"
                disabled={disabled}
                onClick={() => void submit(false, 'draft')}
              >
                {busy === 'draft' ? 'Saving...' : 'Save as draft'}
              </button>
              <button type="submit" className="playlist-button playlist-button-primary" disabled={disabled}>
                {busy === 'publish' ? 'Publishing...' : 'Publish'}
              </button>
            </>
          )}
        </div>
      </form>

      {/* The pop-up has its own form, so it sits outside the song form. */}
      {albumDialog && (
        <AlbumDialog
          onClose={() => setAlbumDialog(false)}
          onSaved={(album) => {
            setAlbums((current) => [album, ...current]);
            setAlbumId(String(album.id));
            setAlbumDialog(false);
          }}
        />
      )}
    </>
  );
}
