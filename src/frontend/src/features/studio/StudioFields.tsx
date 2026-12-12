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
  const shown = problem || error;

  return (
    <div className="studio-file">
      <label className={`playlist-button studio-file-button${disabled ? ' studio-file-disabled' : ''}`}>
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
