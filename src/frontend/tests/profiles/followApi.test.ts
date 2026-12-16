// WBS-4.4: typed calls for the Follow API (WBS-4.3).

import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../src/lib/api/client';
import {
  followUser,
  getFollowers,
  getFollowing,
  getFriends,
  unfollowUser,
} from '../../src/features/profiles/followApi';

const person = { id: 12, username: 'band', display_name: 'The Band', avatar_url: null, role: 'musician' as const };
const page = {
  count: 1,
  next: null,
  previous: null,
  results: [{ ...person, is_following: true }],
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

const requested = (fetchMock: ReturnType<typeof mockFetch>) => {
  const [input, init] = fetchMock.mock.calls[0];
  return { url: new URL(String(input), 'http://test'), method: init?.method };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('follow api', () => {
  it('follows a user with POST and returns the new state', async () => {
    const fetchMock = mockFetch({ is_following: true, follower_count: 41 });

    await expect(followUser(12)).resolves.toEqual({ is_following: true, follower_count: 41 });

    const { url, method } = requested(fetchMock);
    expect(url.pathname).toBe('/api/profiles/12/follow/');
    expect(method).toBe('POST');
  });

  it('unfollows a user with DELETE and returns the new state', async () => {
    const fetchMock = mockFetch({ is_following: false, follower_count: 40 });

    await expect(unfollowUser(12)).resolves.toEqual({ is_following: false, follower_count: 40 });

    const { url, method } = requested(fetchMock);
    expect(url.pathname).toBe('/api/profiles/12/follow/');
    expect(method).toBe('DELETE');
  });

  it('lists the followers of a user, first page by default', async () => {
    const fetchMock = mockFetch(page);

    await expect(getFollowers('12')).resolves.toEqual(page);

    const { url, method } = requested(fetchMock);
    expect(url.pathname).toBe('/api/profiles/12/followers/');
    expect(url.searchParams.get('page')).toBe('1');
    expect(method).toBe('GET');
  });

  it('asks for the requested page of the following list', async () => {
    const fetchMock = mockFetch(page);

    await getFollowing('12', 3);

    const { url } = requested(fetchMock);
    expect(url.pathname).toBe('/api/profiles/12/following/');
    expect(url.searchParams.get('page')).toBe('3');
  });

  it('lists the signed-in user\'s friends', async () => {
    const friends = { ...page, results: [{ ...page.results[0], now_playing: null }] };
    const fetchMock = mockFetch(friends);

    await expect(getFriends()).resolves.toEqual(friends);

    const { url } = requested(fetchMock);
    expect(url.pathname).toBe('/api/me/friends/');
    expect(url.searchParams.get('page')).toBe('1');
  });

  it('throws an ApiError with the code when the server refuses', async () => {
    mockFetch({ error: { code: 'cannot_follow_self', message: 'You cannot follow yourself.' } }, 400);

    await expect(followUser(7)).rejects.toMatchObject({
      status: 400,
      code: 'cannot_follow_self',
    });
    await expect(followUser(7)).rejects.toBeInstanceOf(ApiError);
  });
});
