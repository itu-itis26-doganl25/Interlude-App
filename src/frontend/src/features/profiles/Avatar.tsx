// Owner: C (Sudenaz). A person's picture, or their initials when they have none (WBS-4.2).

import type { Person } from './api';

type AvatarProps = {
  person: Pick<Person, 'display_name' | 'username' | 'avatar_url'>;
  size?: 'small' | 'large';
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

export function Avatar({ person, size = 'small' }: AvatarProps) {
  const name = person.display_name || person.username;
  if (person.avatar_url) {
    return <img className={`avatar avatar-${size}`} src={person.avatar_url} alt="" />;
  }
  return (
    <span className={`avatar avatar-${size} avatar-initials`} aria-hidden="true">
      {initials(name)}
    </span>
  );
}
