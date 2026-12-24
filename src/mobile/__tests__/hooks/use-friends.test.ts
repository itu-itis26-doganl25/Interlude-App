import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { useFriends } from '@/hooks/use-friends';
import { userService, type Friend } from '@/services';
import { deferred } from '../helpers/deferred';
import { makeFriend, makeSong, makeUser } from '../helpers/fixtures';

// Odak durumu testten yönetilir.
const mockFocus = { focused: true };
jest.mock('expo-router', () => {
  const React = require('react');
  return {
    useFocusEffect: (callback: () => void | (() => void)) => {
      const { focused } = mockFocus;
      React.useEffect(() => (focused ? callback() : undefined), [callback, focused]);
    },
  };
});

jest.mock('@/services', () => ({
  ...jest.requireActual('@/services'),
  userService: { getFriends: jest.fn() },
}));

const svc = userService as jest.Mocked<typeof userService>;
const ERROR = 'Could not load your friends. Please try again.';

const friend = (name: string, listening = false) =>
  makeFriend({
    user: makeUser({ id: name, displayName: name }),
    nowPlaying: listening ? { song: makeSong(), room: null } : null,
  });
const first = [friend('caner')];
const second = [friend('melis')];
const names = (friends: Friend[] | null) => friends?.map((f) => f.user.displayName);

let appStateHandlers: ((state: AppStateStatus) => void)[] = [];
let appStateSpy: jest.SpyInstance;

beforeEach(() => {
  jest.useFakeTimers();
  mockFocus.focused = true;
  svc.getFriends.mockReset().mockResolvedValue(first);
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

const advance = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

const toApp = (state: AppStateStatus) =>
  act(async () => {
    appStateHandlers.forEach((handler) => handler(state));
  });

const run = (fn: () => void) =>
  act(async () => {
    fn();
  });

async function mount() {
  const hook = await renderHook(() => useFriends());
  await act(async () => {});
  const setFocus = async (focused: boolean) => {
    mockFocus.focused = focused;
    await hook.rerender(undefined);
    await act(async () => {});
  };
  return { ...hook, setFocus };
}

describe('useFriends: loading', () => {
  it('loads the friends when the screen opens', async () => {
    const d = deferred<Friend[]>();
    svc.getFriends.mockReturnValue(d.promise);
    const { result } = await mount();
    expect(result.current).toMatchObject({ friends: null, loading: true, error: null });
    await act(async () => {
      d.resolve(first);
    });
    expect(result.current).toMatchObject({ friends: first, loading: false, error: null });
  });

  it('puts listening friends first, each group by name', async () => {
    svc.getFriends.mockResolvedValue([
      friend('zeynep'),
      friend('mert', true),
      friend('ali'),
      friend('Bora', true),
    ]);
    const { result } = await mount();
    expect(names(result.current.friends)).toEqual(['Bora', 'mert', 'ali', 'zeynep']);
  });

  it('shows an error and recovers on retry', async () => {
    svc.getFriends.mockRejectedValueOnce(new Error('x'));
    const { result } = await mount();
    expect(result.current).toMatchObject({ friends: null, loading: false, error: ERROR });
    const d = deferred<Friend[]>();
    svc.getFriends.mockReturnValueOnce(d.promise);
    await run(() => result.current.retry());
    expect(result.current.loading).toBe(true);
    await act(async () => {
      d.resolve(first);
    });
    expect(result.current).toMatchObject({ friends: first, loading: false, error: null });
  });

  it('clears the error when a later poll succeeds', async () => {
    svc.getFriends.mockRejectedValueOnce(new Error('x'));
    const { result } = await mount();
    await advance(30_000);
    expect(result.current).toMatchObject({ friends: first, error: null });
  });

  it('flags refreshing during a pull to refresh', async () => {
    const { result } = await mount();
    const d = deferred<Friend[]>();
    svc.getFriends.mockReturnValueOnce(d.promise);
    await run(() => result.current.refresh());
    expect(result.current).toMatchObject({ friends: first, refreshing: true, loading: false });
    await act(async () => {
      d.resolve(second);
    });
    expect(result.current).toMatchObject({ friends: second, refreshing: false });
  });

  it('keeps the list without an error when a refresh fails', async () => {
    const { result } = await mount();
    svc.getFriends.mockRejectedValueOnce(new Error('x'));
    await run(() => result.current.refresh());
    expect(result.current).toMatchObject({ friends: first, refreshing: false, error: null });
  });
});

describe('useFriends: staying fresh', () => {
  it('asks again every 30 seconds', async () => {
    const { result } = await mount();
    await advance(29_999);
    expect(svc.getFriends).toHaveBeenCalledTimes(1);
    svc.getFriends.mockResolvedValueOnce(second);
    await advance(1);
    expect(svc.getFriends).toHaveBeenCalledTimes(2);
    expect(result.current.friends).toEqual(second);
    await advance(30_000);
    expect(svc.getFriends).toHaveBeenCalledTimes(3);
  });

  it('polls silently', async () => {
    const { result } = await mount();
    svc.getFriends.mockReturnValueOnce(deferred<Friend[]>().promise);
    await advance(30_000);
    expect(result.current).toMatchObject({ friends: first, loading: false, refreshing: false });
  });

  it('keeps the list when a poll fails', async () => {
    const { result } = await mount();
    svc.getFriends.mockRejectedValueOnce(new Error('x'));
    await advance(30_000);
    expect(result.current).toMatchObject({ friends: first, error: null });
  });

  it('never runs two requests at once', async () => {
    const { result } = await mount();
    const d = deferred<Friend[]>();
    svc.getFriends.mockReturnValueOnce(d.promise);
    await advance(30_000);
    await advance(90_000);
    await run(() => result.current.refresh());
    expect(svc.getFriends).toHaveBeenCalledTimes(2);
    expect(result.current.refreshing).toBe(true);
    await act(async () => {
      d.resolve(second);
    });
    expect(result.current).toMatchObject({ friends: second, refreshing: false });
    await advance(30_000);
    expect(svc.getFriends).toHaveBeenCalledTimes(3);
  });

  it('stops while the screen is not focused and reloads on return', async () => {
    const hook = await mount();
    await hook.setFocus(false);
    await advance(120_000);
    await toApp('active');
    expect(svc.getFriends).toHaveBeenCalledTimes(1);
    await hook.setFocus(true);
    expect(svc.getFriends).toHaveBeenCalledTimes(2);
    expect(hook.result.current.loading).toBe(false);
  });

  it('does not load before the screen is focused', async () => {
    mockFocus.focused = false;
    await mount();
    await advance(60_000);
    expect(svc.getFriends).not.toHaveBeenCalled();
  });

  it('stops in the background and reloads when the app returns', async () => {
    await mount();
    await toApp('background');
    await advance(120_000);
    expect(svc.getFriends).toHaveBeenCalledTimes(1);
    await toApp('active');
    expect(svc.getFriends).toHaveBeenCalledTimes(2);
    await advance(30_000);
    expect(svc.getFriends).toHaveBeenCalledTimes(3);
  });

  it('stops everything when it unmounts', async () => {
    const hook = await mount();
    await hook.unmount();
    await advance(120_000);
    expect(svc.getFriends).toHaveBeenCalledTimes(1);
    expect(appStateHandlers).toHaveLength(0);
  });
});
