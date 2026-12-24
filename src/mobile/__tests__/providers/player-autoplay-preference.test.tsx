import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { PlayerProvider, usePlayer } from '@/providers/PlayerProvider';
import { listeningService, musicService, recommendationService } from '@/services';
import type { Song } from '@/types/models';
import { mockUseAuth } from '../helpers/auth';
import { deferred } from '../helpers/deferred';
import { createFakeConnectivity } from '../helpers/fakeConnectivity';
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

/** The device preference: "true" or "false". */
const KEY = 'interlude.autoplay';
const PLAYER_KEY = 'interlude.player';
const song = makeSong({ id: 's1', durationMs: 200_000 });

const savedPlayer = (autoplay: boolean) =>
  JSON.stringify({
    version: 1,
    userId: 'u1',
    items: [{ songId: 's1', source: 'user' }],
    originalOrder: ['s1'],
    currentSongId: 's1',
    positionMs: 1000,
    shuffle: false,
    repeat: 'off',
    autoplay,
    openListen: null,
  });

beforeEach(() => {
  mockUseAuth({ user: makeUser() });
  rec.getUpNext.mockReset().mockResolvedValue([]);
  listening.report.mockReset().mockResolvedValue(undefined);
  music.getSongs.mockReset().mockResolvedValue([song]);
});

const settle = () => act(async () => {});

async function mount(storage: MemoryStorage = createMemoryStorage()) {
  const service = createFakePlayerService();
  const connectivity = createFakeConnectivity();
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
  return { ...hook, storage, run };
}

type Player = Awaited<ReturnType<typeof mount>>;

const restored = (player: Player) =>
  waitFor(() => expect(player.result.current.currentSong?.id).toBe('s1'));

describe('player: autoplay preference', () => {
  it('is on when nothing has been chosen, without storing anything', async () => {
    const player = await mount();
    expect(player.result.current.autoplay).toBe(true);
    expect(player.storage.data.has(KEY)).toBe(false);
  });

  it('stores every change, even while the player is empty', async () => {
    const player = await mount();
    await player.run(() => player.result.current.setAutoplay(false));
    expect(player.storage.data.get(KEY)).toBe('false');
    await player.run(() => player.result.current.setAutoplay(true));
    expect(player.storage.data.get(KEY)).toBe('true');
  });

  it('applies the stored choice on the next launch', async () => {
    const player = await mount(createMemoryStorage({ [KEY]: 'false' }));
    expect(player.result.current.autoplay).toBe(false);
    await player.run(() => player.result.current.play(song));
    expect(rec.getUpNext).not.toHaveBeenCalled();
  });

  it('ignores a stored value it does not understand', async () => {
    const player = await mount(createMemoryStorage({ [KEY]: 'maybe' }));
    expect(player.result.current.autoplay).toBe(true);
  });

  it.each([
    ['false', true, false],
    ['true', false, true],
  ])('prefers the stored choice (%s) over the saved player', async (stored, inPlayer, expected) => {
    const player = await mount(
      createMemoryStorage({ [KEY]: stored, [PLAYER_KEY]: savedPlayer(inPlayer) }),
    );
    await restored(player);
    expect(player.result.current.autoplay).toBe(expected);
  });

  it('uses the saved player when there is no stored choice', async () => {
    const player = await mount(createMemoryStorage({ [PLAYER_KEY]: savedPlayer(false) }));
    await restored(player);
    expect(player.result.current.autoplay).toBe(false);
  });

  it('belongs to the device: it survives signing out and another account', async () => {
    const player = await mount();
    await player.run(() => player.result.current.setAutoplay(false));

    mockUseAuth({ status: 'unauthenticated', user: null });
    await player.rerender(undefined);
    await settle();
    expect(player.storage.data.get(KEY)).toBe('false');
    expect(player.result.current.autoplay).toBe(false);

    mockUseAuth({ user: makeUser({ id: 'u2' }) });
    await player.rerender(undefined);
    await settle();
    expect(player.result.current.autoplay).toBe(false);
  });

  it('keeps a change made while the stored choice is still loading', async () => {
    const stored = deferred<string | null>();
    const storage = createMemoryStorage({ [KEY]: 'true' });
    storage.getItem.mockImplementation(async (key: string) =>
      key === KEY ? stored.promise : (storage.data.get(key) ?? null),
    );
    const player = await mount(storage);

    await player.run(() => player.result.current.setAutoplay(false));
    await act(async () => stored.resolve('true'));

    expect(player.result.current.autoplay).toBe(false);
    expect(storage.data.get(KEY)).toBe('false');
  });

  it('keeps working when the choice cannot be stored', async () => {
    const storage = createMemoryStorage();
    storage.setItem.mockRejectedValue(new Error('disk full'));
    const player = await mount(storage);
    await player.run(() => player.result.current.setAutoplay(false));
    expect(player.result.current.autoplay).toBe(false);
  });
});
