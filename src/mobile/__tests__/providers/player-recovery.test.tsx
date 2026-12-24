import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { PlayerProvider, usePlayer } from '@/providers/PlayerProvider';
import { listeningService, musicService, recommendationService } from '@/services';
import type { Song } from '@/types/models';
import { mockUseAuth } from '../helpers/auth';
import { deferred } from '../helpers/deferred';
import { createFakeConnectivity, type FakeConnectivity } from '../helpers/fakeConnectivity';
import { createFakePlayerService } from '../helpers/fakePlayerService';
import { makeSong, makeUser } from '../helpers/fixtures';
import { createMemoryStorage, type MemoryStorage } from '../helpers/memoryStorage';

jest.mock('@/providers/AuthProvider');
jest.mock('@/services', () => ({
  ...jest.requireActual('@/services'),
  recommendationService: { getUpNext: jest.fn() },
  listeningService: { report: jest.fn() },
  musicService: { getSongs: jest.fn() },
}));

const rec = recommendationService as jest.Mocked<typeof recommendationService>;
const listening = listeningService as jest.Mocked<typeof listeningService>;
const music = musicService as jest.Mocked<typeof musicService>;

const KEY = 'interlude.player';
const START = new Date('2026-11-28T12:00:00.000Z');
const song = (n: number) => makeSong({ id: `s${n}`, title: `Song ${n}`, durationMs: 200_000 });
const catalogue = [1, 2, 3, 4, 5, 6, 7, 8].map(song);
const songs = catalogue.slice(0, 5);
const lookup = (ids: string[]) =>
  ids.map((id) => catalogue.find((s) => s.id === id)).filter((s): s is Song => !!s);
const idsOf = (items: { song: { id: string } }[]) => items.map((i) => i.song.id);

/** The saved format, version 1. */
const snapshot = (o: Record<string, unknown> = {}) => ({
  version: 1,
  userId: 'u1',
  items: [
    { songId: 's1', source: 'user' },
    { songId: 's2', source: 'user' },
    { songId: 's3', source: 'recommended' },
  ],
  originalOrder: ['s1', 's2', 's3'],
  currentSongId: 's2',
  positionMs: 42_000,
  shuffle: false,
  repeat: 'off',
  autoplay: false,
  openListen: { startedAt: '2026-11-28T11:00:00.000Z' },
  ...o,
});

const seeded = (o: Record<string, unknown> = {}) =>
  createMemoryStorage({ [KEY]: JSON.stringify(snapshot(o)) });

let appStateHandlers: ((state: AppStateStatus) => void)[] = [];
let appStateSpy: jest.SpyInstance;

beforeEach(() => {
  mockUseAuth({ user: makeUser() });
  rec.getUpNext.mockReset().mockResolvedValue([]);
  listening.report.mockReset().mockResolvedValue(undefined);
  music.getSongs.mockReset().mockImplementation(async (ids) => lookup(ids));
  appStateHandlers = [];
  appStateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    appStateHandlers.push(handler);
    return { remove: () => (appStateHandlers = appStateHandlers.filter((h) => h !== handler)) };
  });
});

afterEach(() => {
  appStateSpy.mockRestore();
  jest.useRealTimers();
});

const settle = () => act(async () => {});

async function mount(
  storage: MemoryStorage = createMemoryStorage(),
  connectivity: FakeConnectivity = createFakeConnectivity(),
) {
  const service = createFakePlayerService();
  const wrapper = ({ children }: { children: React.ReactNode }) => (
    <PlayerProvider service={service} storage={storage} connectivity={connectivity}>
      {children}
    </PlayerProvider>
  );
  const hook = await renderHook(() => usePlayer(), { wrapper });
  await settle();
  const run = (fn: () => void) =>
    act(async () => {
      fn();
    });
  const saved = () => storage.read(KEY);
  return { ...hook, service, storage, connectivity, run, saved };
}

type Player = Awaited<ReturnType<typeof mount>>;

const restored = async (player: Player, id: string) =>
  waitFor(() => expect(player.result.current.currentSong?.id).toBe(id));

const lastPrefetch = (player: Player) => {
  const { calls } = player.service.prefetch.mock;
  return (calls[calls.length - 1][0] as Song[]).map((s) => s.id);
};

// ----- saving -----

describe('player recovery: saving', () => {
  it('saves nothing until something is played', async () => {
    const player = await mount();
    expect(player.saved()).toBeNull();
  });

  it('saves the queue and the open listen when playing', async () => {
    const player = await mount();
    await player.run(() => player.result.current.play(songs[1], songs.slice(0, 3)));
    expect(player.saved()).toMatchObject({
      version: 1,
      userId: 'u1',
      items: [
        { songId: 's1', source: 'user' },
        { songId: 's2', source: 'user' },
        { songId: 's3', source: 'user' },
      ],
      originalOrder: ['s1', 's2', 's3'],
      currentSongId: 's2',
      positionMs: 0,
      shuffle: false,
      repeat: 'off',
      autoplay: true,
      openListen: { startedAt: expect.any(String) },
    });
  });

  it('saves the position at once on pause and on seek', async () => {
    const player = await mount();
    await player.run(() => player.result.current.play(songs[0], songs));
    await player.run(() => player.service.emitProgress(3000));
    await player.run(() => player.result.current.toggle());
    expect(player.saved().positionMs).toBe(3000);
    await player.run(() => player.result.current.seek(90_000));
    expect(player.saved().positionMs).toBe(90_000);
  });

  it('saves the position at most every 5 seconds while playing', async () => {
    jest.useFakeTimers();
    jest.setSystemTime(START);
    const player = await mount();
    await player.run(() => player.result.current.play(songs[0], songs));
    const at = async (ms: number) => {
      jest.setSystemTime(new Date(START.getTime() + ms));
      await player.run(() => player.service.emitProgress(ms));
      return player.saved().positionMs;
    };
    expect(await at(1000)).toBe(0);
    expect(await at(6000)).toBe(6000);
    expect(await at(7000)).toBe(6000);
  });

  it('saves when the app goes to the background', async () => {
    const player = await mount();
    await player.run(() => player.result.current.play(songs[0], songs));
    await player.run(() => player.service.emitProgress(2000));
    await player.run(() => appStateHandlers.forEach((handler) => handler('background')));
    expect(player.saved().positionMs).toBe(2000);
  });

  it('saves setting changes', async () => {
    const player = await mount();
    await player.run(() => player.result.current.play(songs[0], songs));
    await player.run(() => player.result.current.toggleShuffle());
    await player.run(() => player.result.current.cycleRepeat());
    await player.run(() => player.result.current.setAutoplay(false));
    expect(player.saved()).toMatchObject({ shuffle: true, repeat: 'all', autoplay: false });
    expect(player.saved().originalOrder).toEqual(['s1', 's2', 's3', 's4', 's5']);
  });
});

// ----- restoring -----

describe('player recovery: restoring', () => {
  it('comes back paused at the saved position', async () => {
    const player = await mount(seeded({ repeat: 'all' }));
    await restored(player, 's2');
    expect(music.getSongs).toHaveBeenCalledWith(['s1', 's2', 's3']);
    expect(player.result.current).toMatchObject({
      currentIndex: 1,
      isPlaying: false,
      positionMs: 42_000,
      shuffle: false,
      repeat: 'all',
      autoplay: false,
    });
    expect(player.result.current.queue.map((i) => i.source)).toEqual([
      'user',
      'user',
      'recommended',
    ]);
    expect(player.service.load).toHaveBeenCalledWith(songs[1]);
    expect(player.service.seek).toHaveBeenCalledWith(42_000);
    expect(player.service.play).not.toHaveBeenCalled();
  });

  it('continues from there when the user presses play', async () => {
    const player = await mount(seeded());
    await restored(player, 's2');
    await player.run(() => player.result.current.toggle());
    expect(player.service.play).toHaveBeenCalled();
    expect(player.result.current).toMatchObject({ isPlaying: true, positionMs: 42_000 });
  });

  it('survives a real restart', async () => {
    const storage = createMemoryStorage();
    const first = await mount(storage);
    await first.run(() => first.result.current.play(songs[2], songs));
    await first.run(() => first.result.current.seek(15_000));
    await first.unmount();
    const second = await mount(storage);
    await restored(second, 's3');
    expect(idsOf(second.result.current.queue)).toEqual(['s1', 's2', 's3', 's4', 's5']);
    expect(second.result.current.positionMs).toBe(15_000);
  });

  it('can still undo a shuffle', async () => {
    const player = await mount(
      seeded({
        items: ['s2', 's3', 's1'].map((songId) => ({ songId, source: 'user' })),
        originalOrder: ['s1', 's2', 's3'],
        shuffle: true,
      }),
    );
    await restored(player, 's2');
    await player.run(() => player.result.current.toggleShuffle());
    expect(idsOf(player.result.current.queue)).toEqual(['s1', 's2', 's3']);
    expect(player.result.current.currentSong?.id).toBe('s2');
  });

  it('leaves out songs that no longer exist', async () => {
    music.getSongs.mockImplementation(async (ids) => lookup(ids).filter((s) => s.id !== 's1'));
    const player = await mount(seeded());
    await restored(player, 's2');
    expect(idsOf(player.result.current.queue)).toEqual(['s2', 's3']);
    expect(player.result.current.positionMs).toBe(42_000);
  });

  it('moves to the next song from the start when the current one is gone', async () => {
    music.getSongs.mockImplementation(async (ids) => lookup(ids).filter((s) => s.id !== 's2'));
    const player = await mount(seeded());
    await restored(player, 's3');
    expect(player.result.current.positionMs).toBe(0);
    await player.run(() => player.result.current.play(songs[0], songs));
    // The unfinished listen belonged to the removed song.
    expect(listening.report).not.toHaveBeenCalled();
  });

  it('stays empty and forgets the record when no song is left', async () => {
    music.getSongs.mockResolvedValue([]);
    const player = await mount(seeded());
    await waitFor(() => expect(player.saved()).toBeNull());
    expect(player.result.current.currentSong).toBeNull();
  });

  it("ignores and deletes another user's record", async () => {
    const player = await mount(seeded({ userId: 'someone-else' }));
    expect(music.getSongs).not.toHaveBeenCalled();
    expect(player.result.current.currentSong).toBeNull();
    expect(player.saved()).toBeNull();
  });

  it.each(['not json', '{}', JSON.stringify(snapshot({ version: 99 }))])(
    'ignores an unreadable record (%#)',
    async (raw) => {
      const player = await mount(createMemoryStorage({ [KEY]: raw }));
      expect(player.result.current.currentSong).toBeNull();
      expect(music.getSongs).not.toHaveBeenCalled();
    },
  );

  it('gives way to a song the user starts while restoring', async () => {
    const d = deferred<Song[]>();
    music.getSongs.mockReturnValue(d.promise);
    const player = await mount(seeded());
    await player.run(() => player.result.current.play(songs[4]));
    await act(async () => {
      d.resolve(lookup(['s1', 's2', 's3']));
    });
    expect(player.result.current.currentSong?.id).toBe('s5');
    expect(player.saved().currentSongId).toBe('s5');
  });

  it('keeps the record when the lookup fails and retries when online', async () => {
    music.getSongs.mockRejectedValueOnce(new Error('offline'));
    const player = await mount(seeded());
    expect(player.result.current.currentSong).toBeNull();
    expect(player.saved()).toEqual(snapshot());
    await player.run(() => player.connectivity.emit(true));
    await restored(player, 's2');
  });
});

// ----- rooms and signing out -----

describe('player recovery: rooms and signing out', () => {
  it('keeps the last player when a room clears it', async () => {
    const storage = createMemoryStorage();
    const first = await mount(storage);
    await first.run(() => first.result.current.play(songs[1], songs));
    await first.run(() => first.service.emitProgress(33_000));
    await first.run(() => first.result.current.clear());
    expect(first.saved()).toMatchObject({
      currentSongId: 's2',
      positionMs: 33_000,
      openListen: null,
    });
    expect(listening.report).toHaveBeenCalledTimes(1);
    await first.unmount();

    const second = await mount(storage);
    await restored(second, 's2');
    expect(second.result.current.isPlaying).toBe(false);
    await second.run(() => second.result.current.play(songs[3], songs));
    // The listen was already reported when the room opened.
    expect(listening.report).toHaveBeenCalledTimes(1);
  });

  it('deletes the record on sign-out', async () => {
    const player = await mount(seeded());
    await restored(player, 's2');
    mockUseAuth({ status: 'unauthenticated', user: null });
    await player.rerender(undefined);
    await settle();
    expect(player.result.current.currentSong).toBeNull();
    expect(player.saved()).toBeNull();
  });

  it('keeps it when the app starts without a session, and restores after signing in', async () => {
    mockUseAuth({ status: 'loading', user: null });
    const player = await mount(seeded());
    mockUseAuth({ status: 'unauthenticated', user: null });
    await player.rerender(undefined);
    await settle();
    expect(player.saved()).toEqual(snapshot());
    expect(music.getSongs).not.toHaveBeenCalled();
    mockUseAuth({ user: makeUser() });
    await player.rerender(undefined);
    await restored(player, 's2');
  });

  it('restores nothing when the user signs out during the lookup', async () => {
    const d = deferred<Song[]>();
    music.getSongs.mockReturnValue(d.promise);
    const player = await mount(seeded());
    mockUseAuth({ status: 'unauthenticated', user: null });
    await player.rerender(undefined);
    await act(async () => {
      d.resolve(lookup(['s1', 's2', 's3']));
    });
    expect(player.result.current.currentSong).toBeNull();
    expect(player.saved()).toBeNull();
  });
});

// ----- the unfinished listen -----

describe('player recovery: the unfinished listen', () => {
  const original = {
    songId: 's2',
    roomId: null,
    startedAt: '2026-11-28T11:00:00.000Z',
    skipped: true,
  };

  it('is not reported by restoring', async () => {
    const player = await mount(seeded());
    await restored(player, 's2');
    expect(listening.report).not.toHaveBeenCalled();
  });

  it('goes on as the same listen after pressing play', async () => {
    const player = await mount(seeded());
    await restored(player, 's2');
    await player.run(() => player.result.current.toggle());
    await player.run(() => player.service.emitProgress(50_000));
    await player.run(() => player.result.current.next());
    expect(listening.report.mock.calls).toEqual([[{ ...original, durationListenedMs: 50_000 }]]);
  });

  it('is reported once when another song replaces it', async () => {
    const player = await mount(seeded());
    await restored(player, 's2');
    await player.run(() => player.result.current.play(songs[3], songs));
    expect(listening.report.mock.calls).toEqual([[{ ...original, durationListenedMs: 42_000 }]]);
  });
});

// ----- connection -----

describe('player: losing the connection', () => {
  it('pauses where it is and does not resume by itself', async () => {
    const player = await mount();
    await player.run(() => player.result.current.play(songs[0], songs));
    await player.run(() => player.service.emitProgress(8000));
    await player.run(() => player.connectivity.emit(false));
    expect(player.service.pause).toHaveBeenCalled();
    expect(player.result.current).toMatchObject({ isPlaying: false, positionMs: 8000 });
    expect(player.saved().positionMs).toBe(8000);
    player.service.play.mockClear();
    await player.run(() => player.connectivity.emit(true));
    expect(player.service.play).not.toHaveBeenCalled();
    expect(player.result.current.isPlaying).toBe(false);
  });

  it('lets the user press play while offline', async () => {
    const player = await mount();
    await player.run(() => player.result.current.play(songs[0], songs));
    await player.run(() => player.connectivity.emit(false));
    await player.run(() => player.result.current.toggle());
    expect(player.result.current.isPlaying).toBe(true);
  });

  it('does not report a listen just because it paused', async () => {
    const player = await mount();
    await player.run(() => player.result.current.play(songs[0], songs));
    await player.run(() => player.connectivity.emit(false));
    expect(listening.report).not.toHaveBeenCalled();
  });

  it('stops listening when it unmounts', async () => {
    const player = await mount();
    await player.unmount();
    expect(player.connectivity.listenerCount()).toBe(0);
  });
});

// ----- prefetch -----

describe('player: prefetch', () => {
  it('asks for the next five songs', async () => {
    const player = await mount();
    await player.run(() => player.result.current.play(catalogue[0], catalogue));
    expect(lastPrefetch(player)).toEqual(['s2', 's3', 's4', 's5', 's6']);
  });

  it('replaces the list as the queue moves, so skipped songs are dropped', async () => {
    const player = await mount();
    await player.run(() => player.result.current.play(catalogue[0], catalogue));
    await player.run(() => player.result.current.playQueueItem(5));
    expect(lastPrefetch(player)).toEqual(['s7', 's8']);
  });

  it('does not ask again while only the position changes', async () => {
    const player = await mount();
    await player.run(() => player.result.current.play(catalogue[0], catalogue));
    const before = player.service.prefetch.mock.calls.length;
    await player.run(() => player.service.emitProgress(1000));
    await player.run(() => player.service.emitProgress(2000));
    await player.run(() => player.result.current.toggle());
    expect(player.service.prefetch.mock.calls.length).toBe(before);
  });

  it('wraps around with repeat "all"', async () => {
    const player = await mount();
    await player.run(() => player.result.current.play(songs[3], songs));
    expect(lastPrefetch(player)).toEqual(['s5']);
    await player.run(() => player.result.current.cycleRepeat());
    expect(lastPrefetch(player)).toEqual(['s5', 's1', 's2', 's3']);
  });

  it('includes recommended songs once they arrive', async () => {
    rec.getUpNext.mockResolvedValue([catalogue[6]]);
    const player = await mount();
    await player.run(() => player.result.current.play(songs[0], [songs[0]]));
    await waitFor(() => expect(lastPrefetch(player)).toEqual(['s7']));
  });

  it('drops everything when the player is cleared and never counts as a listen', async () => {
    const player = await mount();
    await player.run(() => player.result.current.play(catalogue[0], catalogue));
    expect(listening.report).not.toHaveBeenCalled();
    await player.run(() => player.result.current.clear());
    expect(lastPrefetch(player)).toEqual([]);
  });
});
