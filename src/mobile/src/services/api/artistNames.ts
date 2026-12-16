/**
 * Songs, albums and rooms only carry the username, so the display name and photo are
 * read from the profile. Delete this when the server sends them along.
 */
import type { Names, PersonRef } from './catalogAdapters';
import type { HttpClient } from './httpClient';
import { mapLimit, REQUEST_LIMIT } from './mapLimit';

export interface PersonCard {
  displayName: string;
  avatarUrl: string | null;
}

export interface ArtistNames {
  resolve(people: PersonRef[]): Promise<Names>;
}

export interface People {
  /** The username and no photo when the profile cannot be read. */
  card(person: PersonRef): Promise<PersonCard>;
}

export function createArtistNames(
  http: HttpClient,
): ArtistNames & People & { forget(userId: number): void } {
  /** Finished and running look-ups; a failed one is removed, so it is tried again. */
  const known = new Map<number, Promise<PersonCard>>();

  const card = ({ id, username }: PersonRef) => {
    let found = known.get(id);
    if (!found) {
      found = http
        .request<{ user: { display_name: string; avatar_url?: string | null } }>(`profiles/${id}/`)
        .then(
          ({ user }) => ({
            displayName: user.display_name || username,
            avatarUrl: user.avatar_url ?? null,
          }),
          () => {
            known.delete(id);
            return { displayName: username, avatarUrl: null };
          },
        );
      known.set(id, found);
    }
    return found;
  };

  return {
    card,

    /** For a name that has just been changed. */
    forget(userId) {
      known.delete(userId);
    },

    async resolve(people) {
      const unique = [...new Map(people.map((person) => [person.id, person])).values()];
      const cards = await mapLimit(unique, REQUEST_LIMIT, card);
      return new Map(unique.map((person, i) => [person.id, cards[i].displayName]));
    },
  };
}
