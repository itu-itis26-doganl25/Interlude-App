// Owner: A (Şevval). Form pieces shared by the song form and the album pop-up.
import { useState } from 'react';
import { Icon } from '../../components/Icon';
import type { IconName } from '../../components/Icon';
import { checkFile, fileSize } from './api';
import { useObjectUrl } from './useObjectUrl';

/**
 * A file chooser that checks type and size before anything is uploaded.
 * `onChange(null)` means the chosen file was not usable.
 */
export function FilePicker({ label, kind, accept, file, hint, error, disabled, onChange }: {
  label: string;
  kind: 'audio' | 'image';
  accept: string;
  file: File | null;
  hint: string;
  /** A server-side error for this field. */
  error?: string;
  disabled?: boolean;
  onChange: (file: File | null) => void;
}) {
  const [problem, setProblem] = useState('');
  // Only for the look of the drop area while a file is dragged over it.
  const [dragging, setDragging] = useState(false);
  const shown = problem || error;

  return (
    <div className="studio-file">
      <label
        className={`playlist-button studio-file-button${disabled ? ' studio-file-disabled' : ''}${dragging ? ' studio-file-drag' : ''}`}
        onDragOver={() => { if (!dragging) setDragging(true); }}
        onDragLeave={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
        }}
        onDrop={() => setDragging(false)}
      >
        <Icon name="upload" width="16" height="16" />
        {file ? 'Change file' : 'Choose file'}
        <input
          className="studio-file-input"
          type="file"
          accept={accept}
          aria-label={label}
          disabled={disabled}
          onChange={(event) => {
            const chosen = event.target.files?.[0] ?? null;
            event.target.value = ''; // choosing the same file again still fires change
            if (!chosen) return;
            const issue = checkFile(chosen, kind);
            setProblem(issue);
            onChange(issue ? null : chosen);
          }}
        />
      </label>
      <span className="studio-file-name">
        {file ? `${file.name} · ${fileSize(file.size)}` : hint}
      </span>
      {shown && <p className="studio-field-error" role="alert">{shown}</p>}
    </div>
  );
}

/** The new cover if one is chosen, else the current one, else an icon. */
export function CoverPreview({ file, current, icon = 'music' }: {
  file: File | null;
  current: string | null;
  icon?: IconName;
}) {
  const preview = useObjectUrl(file);
  const src = preview ?? current;
  return (
    <span className="studio-cover" aria-hidden="true">
      {src ? <img src={src} alt="" /> : <Icon name={icon} />}
    </span>
  );
}

/**
 * Genres from the fixed list: pick from the menu, remove with ×. The menu only
 * offers genres not chosen yet, and closes at `max`.
 */
export function GenrePicker({ options, value, max, error, disabled, onChange }: {
  options: string[];
  value: string[];
  max: number;
  error?: string;
  disabled?: boolean;
  onChange: (genres: string[]) => void;
}) {
  const available = options.filter((name) => !value.includes(name));
  const full = value.length >= max;

  return (
    <fieldset className="studio-field studio-genres" disabled={disabled}>
      <legend>Genres <small>(optional, up to {max})</small></legend>
      {value.length > 0 && (
        <ul className="studio-genre-chips" aria-label="Chosen genres">
          {value.map((name) => (
            <li key={name}>
              {name}
              <button
                type="button"
                aria-label={`Remove ${name}`}
                onClick={() => onChange(value.filter((item) => item !== name))}
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      )}
      <select
        aria-label="Add a genre"
        value=""
        disabled={full || available.length === 0}
        onChange={(event) => {
          if (event.target.value) onChange([...value, event.target.value]);
        }}
      >
        <option value="">
          {full
            ? `You chose ${max}, the most a song can have`
            : options.length === 0
              ? 'Genres could not be loaded'
              : 'Add a genre…'}
        </option>
        {available.map((name) => <option key={name} value={name}>{name}</option>)}
      </select>
      {error && <span className="studio-field-error" role="alert">{error}</span>}
    </fieldset>
  );
}
