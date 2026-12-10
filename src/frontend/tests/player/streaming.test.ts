import {
  afterEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import {
  getStreamAccess,
  resolveStream,
  getBatchStreamAccess,
} from '../../src/features/player/streaming';

const url = 'https://example.test/audio/11?sig=test';
const expires_at = '2099-01-01T00:00:00Z';

function mockResponse(data: unknown, status = 200) {
  const fetchMock = vi.fn(async () =>
    new Response(JSON.stringify(data), {
      status,
      headers: {
        'Content-Type': 'application/json',
      },
    }),
  );

  vi.stubGlobal('fetch', fetchMock);

  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Streaming API adapter', () => {
  it('resolves a stream URL through the catalogue API', async () => {
    const fetchMock = mockResponse({
      stream_url: url,
      expires_at,
    });

    const signal = new AbortController().signal;

    expect(await resolveStream(11, signal)).toBe(url);

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/catalogue/songs/11/stream/'),
      expect.objectContaining({
        method: 'GET',
        signal,
        cache: 'no-store',
      }),
    );
  });

  it('supports the url response field', async () => {
    mockResponse({ url, expires_at });

    expect(await getStreamAccess(11)).toEqual({
      url,
      expiresAt: Date.parse(expires_at),
    });
  });

  it('rejects an invalid song ID without an API request', async () => {
    const fetchMock = mockResponse({ url, expires_at });

    await expect(getStreamAccess(-1))
      .rejects.toThrow('Invalid song ID.');

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects a missing stream URL', async () => {
    mockResponse({ expires_at });

    await expect(getStreamAccess(11))
      .rejects.toThrow('Missing stream URL.');
  });

  it.each([
    'not-a-url',
    'javascript:alert(1)',
    'https://user:password@example.test/audio',
  ])('rejects an invalid stream URL: %s', async (invalid) => {
    mockResponse({
      url: invalid,
      expires_at,
    });

    await expect(getStreamAccess(11))
      .rejects.toThrow('Invalid stream URL.');
  });

  it('rejects invalid expiration metadata', async () => {
    mockResponse({
      url,
      expires_at: 'invalid',
    });

    await expect(getStreamAccess(11))
      .rejects.toThrow('Invalid stream expiration.');
  });

  it('rejects an already expired stream', async () => {
    mockResponse({
      url,
      expires_at: '2000-01-01T00:00:00Z',
    });

    await expect(getStreamAccess(11))
      .rejects.toThrow('Stream URL has expired.');
  });

  it('preserves standardized backend errors', async () => {
    mockResponse({
      error: {
        code: 'not_found',
        message: 'Song not found.',
      },
    }, 404);

    await expect(getStreamAccess(11))
      .rejects.toMatchObject({
        status: 404,
        code: 'not_found',
        message: 'Song not found.',
      });
  });
});
describe('Batch streaming API', () => {
  const song = {
    id: 11,
    title: 'Morning light',
    artist: { id: 9, username: 'artist' },
    duration_seconds: 185,
    cover: null,
  };

  it('resolves unique song IDs and reports unavailable songs', async () => {
    const fetchMock = mockResponse({
      results: [
        { song, stream_url: url, expires_at },
      ],
      unavailable: [12],
    });

    const signal = new AbortController().signal;

    expect(
      await getBatchStreamAccess([11, 12, 11], signal),
    ).toEqual({
      results: [{
        song,
        url,
        expiresAt: Date.parse(expires_at),
      }],
      unavailable: [12],
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/stream-urls/'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ song_ids: [11, 12] }),
        signal,
        cache: 'no-store',
      }),
    );
  });

  it('returns an empty batch without an API request', async () => {
    const fetchMock = mockResponse({});

    expect(await getBatchStreamAccess([])).toEqual({
      results: [],
      unavailable: [],
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects batches larger than 50 unique songs', async () => {
    const fetchMock = mockResponse({});

    const ids = Array.from(
      { length: 51 },
      (_, index) => index + 1,
    );

    await expect(getBatchStreamAccess(ids))
      .rejects.toThrow('Too many songs');

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects invalid song IDs', async () => {
    const fetchMock = mockResponse({});

    await expect(getBatchStreamAccess([11, -1]))
      .rejects.toThrow('Invalid song ID.');

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('rejects incomplete batch responses', async () => {
    mockResponse({
      results: [],
      unavailable: [],
    });

    await expect(getBatchStreamAccess([11]))
      .rejects.toThrow('Incomplete batch streaming response.');
  });

  it('rejects expired batch stream URLs', async () => {
    mockResponse({
      results: [{
        song,
        stream_url: url,
        expires_at: '2000-01-01T00:00:00Z',
      }],
      unavailable: [],
    });

    await expect(getBatchStreamAccess([11]))
      .rejects.toThrow('Stream URL has expired.');
  });
});