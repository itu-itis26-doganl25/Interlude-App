import * as Network from 'expo-network';
import { createConnectivityService } from '@/services/connectivityService';
import { deferred } from '../helpers/deferred';

const getState = Network.getNetworkStateAsync as jest.Mock;
const addListener = Network.addNetworkStateListener as jest.Mock;
const ONLINE = { isConnected: true, isInternetReachable: true };
const OFFLINE = { isConnected: false, isInternetReachable: false };

const flush = () => new Promise<void>((resolve) => setImmediate(resolve));

let emit: (state: object) => void;
let remove: jest.Mock;

beforeEach(() => {
  remove = jest.fn();
  addListener.mockImplementation((listener: (state: object) => void) => {
    emit = listener;
    return { remove };
  });
  getState.mockResolvedValue(ONLINE);
});

async function subscribe() {
  const listener = jest.fn();
  const unsubscribe = createConnectivityService().subscribe(listener);
  await flush();
  return { listener, unsubscribe };
}

describe('connectivity service', () => {
  it('reports the current state first, then every change once', async () => {
    const { listener } = await subscribe();
    emit(ONLINE);
    emit(OFFLINE);
    emit(OFFLINE);
    emit(ONLINE);
    expect(listener.mock.calls).toEqual([[true], [false], [true]]);
  });

  it.each([
    [{ isConnected: false }, false],
    [{ isConnected: true, isInternetReachable: false }, false],
    [{ isConnected: true }, true],
    [{}, true],
  ])('reads %o as online: %s', async (state, online) => {
    getState.mockResolvedValue(state);
    const { listener } = await subscribe();
    expect(listener).toHaveBeenCalledWith(online);
  });

  it('ignores a late first answer after a newer event', async () => {
    const first = deferred<object>();
    getState.mockReturnValue(first.promise);
    const { listener } = await subscribe();
    emit(OFFLINE);
    first.resolve(ONLINE);
    await flush();
    expect(listener.mock.calls).toEqual([[false]]);
  });

  it('survives a failed first read', async () => {
    getState.mockRejectedValue(new Error('x'));
    const { listener } = await subscribe();
    emit(OFFLINE);
    expect(listener.mock.calls).toEqual([[false]]);
  });

  it('stops after unsubscribing', async () => {
    const { listener, unsubscribe } = await subscribe();
    unsubscribe();
    emit(OFFLINE);
    expect(remove).toHaveBeenCalled();
    expect(listener.mock.calls).toEqual([[true]]);
  });
});
