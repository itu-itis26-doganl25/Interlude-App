// Discovery API client tests (WBS-7.5): browse feed and recently played.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { discoveryApi } from '../../src/features/discovery/api';
import type { BrowseFeed, DiscoverySong } from '../../src/features/discovery/api';
import { ApiError } from '../../src/lib/api/client';

const fetchMock = vi.fn<typeof fetch>();

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

const song: DiscoverySong = {
  id: 3,
  title: 'Blue Hour',
  artist: { id: 9, username: 'nova' },
  album: null,
  album_title: null,
  genre: 'jazz',
  cover: null,
  duration_seconds: 215,
};

const feed: BrowseFeed = {
  rooms: [],
  trending: [song],
  new_songs: [song],
  new_albums: [],
};

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('discoveryApi', () => {
  it('loads the browse feed with a GET request', async () => {
    fetchMock.mockResolvedValueOnce(json(feed));

    await expect(discoveryApi.browse()).resolves.toEqual(feed);

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/analytics\/browse\/$/),
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('loads the recently played songs with a GET request', async () => {
    fetchMock.mockResolvedValueOnce(json([song]));

    await expect(discoveryApi.recentlyPlayed()).resolves.toEqual([song]);

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/analytics\/recently-played\/$/),
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('rejects with an ApiError that carries the server message', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ error: { code: 'server_error', message: 'Feed unavailable' } }, 503),
    );

    const failure = await discoveryApi.browse().catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ApiError);
    expect(failure).toMatchObject({ status: 503, message: 'Feed unavailable' });
  });
});
