import { act, renderHook } from '@testing-library/react-native';
import { AppState, type AppStateStatus } from 'react-native';
import { useListeningSync } from '@/hooks/use-listening-sync';
import { listeningOutbox } from '@/services';
import { mockUseAuth } from '../helpers/auth';
import { createFakeConnectivity } from '../helpers/fakeConnectivity';

jest.mock('@/providers/AuthProvider');
jest.mock('@/services', () => ({
  ...jest.requireActual('@/services'),
  listeningOutbox: { start: jest.fn(), reset: jest.fn(), flush: jest.fn(), report: jest.fn() },
}));

const outbox = listeningOutbox as jest.Mocked<typeof listeningOutbox>;
let appStateHandlers: ((state: AppStateStatus) => void)[] = [];
let appStateSpy: jest.SpyInstance;

beforeEach(() => {
  outbox.start.mockResolvedValue(undefined);
  outbox.reset.mockResolvedValue(undefined);
  outbox.flush.mockResolvedValue(undefined);
  appStateHandlers = [];
  appStateSpy = jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, handler) => {
    appStateHandlers.push(handler);
    return { remove: () => (appStateHandlers = appStateHandlers.filter((h) => h !== handler)) };
  });
});

afterEach(() => appStateSpy.mockRestore());

async function mount(status = 'authenticated') {
  mockUseAuth({ status });
  const connectivity = createFakeConnectivity();
  const hook = await renderHook(() => useListeningSync({ connectivity }));
  const become = async (next: string, extra: object = {}) => {
    mockUseAuth({ status: next, ...extra });
    await hook.rerender(undefined);
  };
  return { ...hook, connectivity, become };
}

const toApp = (state: AppStateStatus) =>
  act(async () => {
    appStateHandlers.forEach((handler) => handler(state));
  });

describe('useListeningSync', () => {
  it('starts the outbox after signing in', async () => {
    const hook = await mount('loading');
    expect(outbox.start).not.toHaveBeenCalled();
    await hook.become('authenticated');
    expect(outbox.start).toHaveBeenCalledTimes(1);
  });

  it('deletes waiting events on sign-out', async () => {
    const hook = await mount();
    await hook.become('unauthenticated', { signedOut: true });
    expect(outbox.reset).toHaveBeenCalledTimes(1);
  });

  it('keeps them when the session expires', async () => {
    const hook = await mount();
    await hook.become('unauthenticated');
    expect(outbox.reset).not.toHaveBeenCalled();
  });

  it('keeps them when the app merely starts without a session', async () => {
    const hook = await mount('loading');
    await hook.become('unauthenticated');
    expect(outbox.reset).not.toHaveBeenCalled();
  });

  it('flushes when the connection returns', async () => {
    const hook = await mount();
    await act(async () => hook.connectivity.emit(false));
    expect(outbox.flush).not.toHaveBeenCalled();
    await act(async () => hook.connectivity.emit(true));
    expect(outbox.flush).toHaveBeenCalledTimes(1);
  });

  it('flushes when the app comes to the front', async () => {
    await mount();
    await toApp('background');
    expect(outbox.flush).not.toHaveBeenCalled();
    await toApp('active');
    expect(outbox.flush).toHaveBeenCalledTimes(1);
  });

  it('does not flush while signed out', async () => {
    const hook = await mount('unauthenticated');
    await act(async () => hook.connectivity.emit(true));
    await toApp('active');
    expect(outbox.flush).not.toHaveBeenCalled();
  });

  it('stops listening when it unmounts', async () => {
    const hook = await mount();
    await hook.unmount();
    expect(hook.connectivity.listenerCount()).toBe(0);
    expect(appStateHandlers).toHaveLength(0);
  });
});
