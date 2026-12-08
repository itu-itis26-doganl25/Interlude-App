import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../src/lib/api/client';
import {
  getMyProfile,
  getProfile,
  isMusicianProfile,
  updateMyProfile,
} from '../../src/features/profiles/api';
import type { Profile } from '../../src/features/profiles/api';

const person = { id: 7, username: 'sude', display_name: 'Sude', avatar_url: null, role: 'listener' as const };
const base = { user: person, bio: '', links: [], is_me: true, follower_count: 0, following_count: 0, is_following: false };
const listenerProfile: Profile = { ...base, recently_played: [], followed_artists: [] };
const musicianProfile: Profile = {
  ...base,
  user: { ...person, role: 'musician' },
  popular_songs: [],
  albums: [],
};

function mockFetch(payload: unknown, status = 200) {
  const fetchMock = vi.fn<typeof fetch>(async () =>
    new Response(JSON.stringify(payload), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('profile api', () => {
  it('loads the signed-in user\'s profile', async () => {
    const fetchMock = mockFetch(listenerProfile);

    await expect(getMyProfile()).resolves.toEqual(listenerProfile);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/profiles/me/');
  });

  it('loads another user\'s profile', async () => {
    const fetchMock = mockFetch(musicianProfile);

    await expect(getProfile('12')).resolves.toEqual(musicianProfile);
    expect(fetchMock.mock.calls[0][0]).toBe('/api/profiles/12/');
  });

  it('returns null for a missing or deactivated profile', async () => {
    mockFetch({ error: { code: 'not_found', message: 'Not found.' } }, 404);
    await expect(getProfile('999')).resolves.toBeNull();
  });

  it('still throws other errors', async () => {
    mockFetch({ error: { code: 'server_error', message: 'Boom.' } }, 500);
    await expect(getProfile('12')).rejects.toBeInstanceOf(ApiError);
  });

  it('tells musician profiles apart', () => {
    expect(isMusicianProfile(musicianProfile)).toBe(true);
    expect(isMusicianProfile(listenerProfile)).toBe(false);
  });
});

describe('updateMyProfile', () => {
  it('sends JSON when there is no new picture', async () => {
    const fetchMock = mockFetch(person);

    await updateMyProfile({ display_name: 'Sudenaz', bio: 'Hi' });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/profiles/me/');
    expect(init?.method).toBe('PATCH');
    expect(new Headers(init?.headers).get('Content-Type')).toBe('application/json');
    expect(JSON.parse(String(init?.body))).toEqual({ display_name: 'Sudenaz', bio: 'Hi' });
  });

  it('sends a multipart form when there is a new picture', async () => {
    const fetchMock = mockFetch(person);
    const avatar = new File(['png'], 'me.png', { type: 'image/png' });
    const links = [{ label: 'Bandcamp', url: 'https://example.bandcamp.com' }];

    await updateMyProfile({ avatar, links });

    const [, init] = fetchMock.mock.calls[0];
    const body = init?.body as FormData;
    expect(body).toBeInstanceOf(FormData);
    expect(body.get('avatar')).toBeInstanceOf(File);
    expect(body.get('links')).toBe(JSON.stringify(links));
    // The browser must set the multipart boundary itself.
    expect(new Headers(init?.headers).has('Content-Type')).toBe(false);
  });
});