// Owner: C (Sudenaz). A person's picture, or their initials when they have none (WBS-4.2).

import { useState } from 'react';
import type { Person } from './api';
import './profiles.css'; // the .avatar styles, also when used outside the profile pages

type AvatarProps = {
  person: Pick<Person, 'display_name' | 'username' | 'avatar_url'>;
  size?: 'small' | 'large' | 'xl';
  onImageError?: () => void;
};

function initials(name: string): string {
  return name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0])
    .join('')
    .toUpperCase();
}

export function Avatar({ person, size = 'small', onImageError }: AvatarProps) {
  // A picture that can't be loaded (expired link, storage down) falls back to the initials,
  // the same way the catalogue's covers fall back to an icon.
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const url = person.avatar_url;
  const name = person.display_name || person.username;

  if (url && url !== failedUrl) {
    return (
      <img className={`avatar avatar-${size}`} src={url} alt="" onError={() => { setFailedUrl(url); onImageError?.(); }} />
    );
  }
  return (
    <span className={`avatar avatar-${size} avatar-initials`} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
