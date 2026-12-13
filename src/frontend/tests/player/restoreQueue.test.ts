import { afterEach, describe, expect, it, vi } from 'vitest';

import {
  lookupSong,
  restoreQueue,
} from '../../src/features/player/restoreQueue';

import type { SongLookup } from '../../src/features/player/restoreQueue';
import type { PlayerTrack } from '../../src/features/player/types';
import type { SavedPlayerState } from '../../src/lib/analytics/playbackRecovery';

const first: PlayerTrack = {
  id: 1,
  title: 'First track',
  artist: { id: 10, username: 'artist' },
  duration_seconds: 180,
};

const second: PlayerTrack = {
  ...first,
  id: 2,
  title: 'Second track',
};

const saved: SavedPlayerState = {
  song: 1,
  position_seconds: 45,
  queue: [1, 2, 1],
  queue_index: 2,
  shuffle: false,
  repeat: 'off',
  autoplay: false,
  updated_at: '2026-12-06T18:00:00Z',
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Saved playback queue restoration', () => {
  it('preserves duplicate songs and restores the exact queue entry', async () => {
    const lookup = vi.fn<SongLookup>(
      async (id) => id === 1 ? first : second,
    );

    expect(await restoreQueue(saved, lookup)).toEqual({
      tracks: [first, second, first],
      index: 2,
      position: 45,
    });

    expect(lookup).toHaveBeenCalledTimes(2);
  });

  it('skips unavailable songs and resets the position if necessary', async () => {
    const lookup = vi.fn<SongLookup>(
      async (id) => id === 2 ? second : null,
    );

    expect(await restoreQueue({
      ...saved,
      queue_index: 0,
    }, lookup)).toEqual({
      tracks: [second],
      index: 0,
      position: 0,
    });
  });

  it('returns null when all songs are unavailable', async () => {
    const lookup = vi.fn<SongLookup>(async () => null);

    expect(await restoreQueue(saved, lookup)).toBeNull();
  });

  it('rejects inconsistent saved queue indices', async () => {
    const lookup = vi.fn<SongLookup>(async () => first);

    expect(await restoreQueue({
      ...saved,
      queue_index: 9,
    }, lookup)).toBeNull();

    expect(lookup).not.toHaveBeenCalled();
  });

  it('preserves temporary lookup failures for retry', async () => {
    const lookup = vi.fn<SongLookup>()
      .mockRejectedValue(new Error('Network unavailable.'));

    await expect(restoreQueue(saved, lookup))
      .rejects.toThrow('Network unavailable.');
  });

  it('uses catalogue song details and treats 404 as unavailable', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({
        detail: 'Not found.',
      }), {
        status: 404,
        headers: {
          'Content-Type': 'application/json',
        },
      }),
    );

    vi.stubGlobal('fetch', fetchMock);

    expect(await lookupSong(1)).toBeNull();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/catalogue/songs/1/'),
      expect.objectContaining({ method: 'GET' }),
    );
  });
});
describe('Batch queue restoration', () => {
  it('restores duplicate songs using one batch request', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({
        results: [first, second].map((song) => ({
          song,
          stream_url: `https://example.test/audio/${song.id}`,
          expires_at: '2099-01-01T00:00:00Z',
        })),
        unavailable: [],
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );

    vi.stubGlobal('fetch', fetchMock);

    expect(await restoreQueue(saved)).toEqual({
      tracks: [first, second, first],
      index: 2,
      position: 45,
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/stream-urls/'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ song_ids: [1, 2] }),
      }),
    );
  });

  it('skips unavailable songs during batch restoration', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      new Response(JSON.stringify({
        results: [{
          song: second,
          stream_url: 'https://example.test/audio/2',
          expires_at: '2099-01-01T00:00:00Z',
        }],
        unavailable: [1],
      }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    ));

    expect(await restoreQueue(saved)).toEqual({
      tracks: [second],
      index: 0,
      position: 0,
    });
  });
});
describe('Batch restoration edge cases', () => {
  it('splits large queues into batches of at most 50 songs', async () => {
    const ids = Array.from(
      { length: 120 },
      (_, index) => index + 1,
    );

    const fetchMock = vi.fn(
      async (_url: string, options: RequestInit) => {
        const { song_ids } = JSON.parse(
          String(options.body),
        ) as { song_ids: number[] };

        return new Response(JSON.stringify({
          results: song_ids.map((id) => ({
            song: { ...first, id },
            stream_url: `https://example.test/audio/${id}`,
            expires_at: '2099-01-01T00:00:00Z',
          })),
          unavailable: [],
        }), {
          headers: {
            'Content-Type': 'application/json',
          },
        });
      },
    );

    vi.stubGlobal('fetch', fetchMock);

    const restored = await restoreQueue({
      ...saved,
      song: 101,
      queue: ids,
      queue_index: 100,
    });

    expect(fetchMock).toHaveBeenCalledTimes(3);

    expect(
      fetchMock.mock.calls.map(([, options]) =>
        JSON.parse(String(options.body)).song_ids.length,
      ),
    ).toEqual([50, 50, 20]);

    expect(restored?.tracks.map((song) => song.id))
      .toEqual(ids);

    expect(restored?.index).toBe(100);
    expect(restored?.position).toBe(45);
  });

  it('does not request streams when already aborted', async () => {
    const controller = new AbortController();
    controller.abort();

    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      restoreQueue(saved, undefined, controller.signal),
    ).rejects.toMatchObject({
      name: 'AbortError',
    });

    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('stops requesting batches after cancellation', async () => {
    const controller = new AbortController();

    const ids = Array.from(
      { length: 60 },
      (_, index) => index + 1,
    );

    const fetchMock = vi.fn(async () => {
      controller.abort();

      return new Response(JSON.stringify({
        results: [],
        unavailable: ids.slice(0, 50),
      }), {
        headers: {
          'Content-Type': 'application/json',
        },
      });
    });

    vi.stubGlobal('fetch', fetchMock);

    await expect(restoreQueue({
      ...saved,
      song: 1,
      queue: ids,
      queue_index: 0,
    }, undefined, controller.signal))
      .rejects.toMatchObject({
        name: 'AbortError',
      });

    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});