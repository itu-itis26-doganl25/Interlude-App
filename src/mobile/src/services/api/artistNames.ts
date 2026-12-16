/**
 * Songs, albums and rooms only carry the username, so the display name is read from
 * the profile. Delete this when the server sends `display_name` with them.
 */
import type { Names, PersonRef } from './catalogAdapters';
import type { HttpClient } from './httpClient';
import { mapLimit, REQUEST_LIMIT } from './mapLimit';

export interface ArtistNames {
  resolve(people: PersonRef[]): Promise<Names>;
}

export function createArtistNames(
  http: HttpClient,
): ArtistNames & { forget(userId: number): void } {
  /** Finished and running look-ups; a failed one is removed, so it is tried again. */
  const known = new Map<number, Promise<string>>();

  const lookUp = ({ id, username }: PersonRef) => {
    let name = known.get(id);
    if (!name) {
      name = http.request<{ user: { display_name: string } }>(`profiles/${id}/`).then(
        (profile) => profile.user.display_name || username,
        () => {
          known.delete(id);
          return username;
        },
      );
      known.set(id, name);
    }
    return name;
  };

  return {
    /** For a name that has just been changed. */
    forget(userId) {
      known.delete(userId);
    },

    async resolve(people) {
      const unique = [...new Map(people.map((person) => [person.id, person])).values()];
      const names = await mapLimit(unique, REQUEST_LIMIT, lookUp);
      return new Map(unique.map((person, i) => [person.id, names[i]]));
    },
  };
}
