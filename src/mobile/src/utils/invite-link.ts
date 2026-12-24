export interface InviteTarget {
  roomId: string;
  inviteToken?: string;
}

const SCHEME = 'interlude://';

/**
 * Reads a room invite from `interlude://room/{id}?invite={token}` or from a bare
 * `/room/{id}` path. Returns null for anything else, including broken links.
 */
export function parseInviteLink(url: string): InviteTarget | null {
  let rest = url;
  if (rest.startsWith(SCHEME)) rest = rest.slice(SCHEME.length);
  else if (rest.includes('://')) return null;

  const [location] = rest.split('#');
  const queryStart = location.indexOf('?');
  const path = queryStart >= 0 ? location.slice(0, queryStart) : location;
  const query = queryStart >= 0 ? location.slice(queryStart + 1) : '';

  const segments = path.split('/').filter(Boolean);
  // "room/create" is the app's own form, not a room.
  if (segments.length !== 2 || segments[0] !== 'room' || segments[1] === 'create') return null;

  try {
    const roomId = decodeURIComponent(segments[1]);
    const pair = query.split('&').find((part) => part.startsWith('invite='));
    const token = pair ? decodeURIComponent(pair.slice('invite='.length)) : '';
    return token ? { roomId, inviteToken: token } : { roomId };
  } catch {
    return null;
  }
}
