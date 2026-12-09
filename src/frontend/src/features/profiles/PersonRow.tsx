// Owner: C (Sudenaz). One person in a list: picture, name and a link to their profile (WBS-4.2, 4.7).

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import type { Person } from './api';
import { Avatar } from './Avatar';
import { profileLink } from './profileLink';

export function PersonRow({ person, action }: { person: Person; action?: ReactNode }) {
  return (
    <li className="person-row">
      <Link to={profileLink(person)} className="person-row-link">
        <Avatar person={person} />
        <span className="person-row-names">
          <strong>{person.display_name || person.username}</strong>
          <small>@{person.username}</small>
        </span>
      </Link>
      {action}
    </li>
  );
}
