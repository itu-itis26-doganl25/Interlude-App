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
