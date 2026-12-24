// Owner: C (Sudenaz). Where a person's profile lives (WBS-4.2).

import { links } from '../../app/paths';
import type { Person } from './api';

/** Musicians have an artist page; everyone else a user page. */
export function profileLink(person: Pick<Person, 'id' | 'role'>): string {
  const id = String(person.id);
  return person.role === 'musician' ? links.musician(id) : links.user(id);
}
