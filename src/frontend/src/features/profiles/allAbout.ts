// The name and "creator" of an artist's automatic playlist, wherever it is listed.

import type { Person } from './api';

/** Shown as plain text: it is not an account, so there is no profile to open. */
export const ALL_ABOUT_CREATOR = 'Interlude';

export function allAboutTitle(artist: Pick<Person, 'username' | 'display_name'>): string {
  return `All about ${artist.display_name || artist.username}`;
}
