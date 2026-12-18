// Room audio hook (#101): connect with a fresh token, expose playback state,
// reconnect when the connection drops, stop when not allowed.

import { act, cleanup, renderHook } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { ApiError } from '../../src/lib/api/client';
import { roomsApi } from '../../src/features/rooms/api';
import {
  connectRoomMedia,
  parseRoomMediaState,
  type ConnectRoomMediaOptions,
} from '../../src/features/rooms/roomMediaConnection';
import { roomPlayback } from '../../src/features/rooms/roomPlayback';
import {
  DISCONNECT_GRACE_MS,
  UNAVAILABLE_RETRY_MS,
  useRoomMedia,
} from '../../src/features/rooms/useRoomMedia';

vi.mock('../../src/features/rooms/roomMediaConnection', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../src/features/rooms/roomMediaConnection')>();
  return { ...actual, connectRoomMedia: vi.fn() };
});

const access = (token: string) => ({
  url: 'http://media.test',
  token,
  expires_at: '2026-12-17T12:00:00Z',
});

let calls: ConnectRoomMediaOptions[];
let closes: ReturnType<typeof vi.fn>[];

beforeEach(() => {
  vi.useFakeTimers();
  roomPlayback.setVolume(1);
  calls = [];
  closes = [];
  vi.spyOn(HTMLMediaElement.prototype, 'pause').mockImplementation(() => {});
  vi.spyOn(HTMLMediaElement.prototype, 'play').mockResolvedValue(undefined);
  vi.mocked(connectRoomMedia).mockImplementation(async (options) => {
    calls.push(options);
    const close = vi.fn();
    closes.push(close);
    return { close };
  });
  let n = 0;
  vi.spyOn(roomsApi, 'mediaToken').mockImplementation(async () => access(`t${++n}`));
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.mocked(connectRoomMedia).mockReset();
});

async function flush() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(0);
  });
}

describe('useRoomMedia', () => {
  it('does nothing while disabled', async () => {
    const { result } = renderHook(() => useRoomMedia({ roomId: '3', enabled: false }));
    await flush();
    expect(result.current.status).toBe('idle');
    expect(roomsApi.mediaToken).not.toHaveBeenCalled();
  });

  it('connects with a fresh token and exposes the playback state', async () => {
    const { result } = renderHook(() => useRoomMedia({ roomId: '3', enabled: true }));
    await flush();

    expect(roomsApi.mediaToken).toHaveBeenCalledWith('3');
    expect(calls[0].roomId).toBe('3');
    expect(calls[0].access.token).toBe('t1');
    expect(result.current.status).toBe('connecting');

    act(() => calls[0].onConnectionState('connected'));
    expect(result.current.status).toBe('connected');

    const state = {
      playing: true,
      position: 42,
      duration: 180,
      song: { id: 5, title: 'Song' },
      targetMs: 300,
    };
    act(() => calls[0].onState(state));
    expect(result.current.state).toEqual(state);
  });

  it('reconnects with a new token when the connection fails', async () => {
    const { result } = renderHook(() => useRoomMedia({ roomId: '3', enabled: true }));
    await flush();
    act(() => calls[0].onConnectionState('connected'));

    act(() => calls[0].onConnectionState('failed'));
    expect(result.current.status).toBe('reconnecting');
    expect(closes[0]).toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(calls).toHaveLength(2);
    expect(calls[1].access.token).toBe('t2');

    // Events from the old connection are ignored.
    act(() => calls[0].onState({
      playing: false, position: 1, duration: 1, song: null, targetMs: 0,
    }));
    expect(result.current.state).toBeNull();
  });

  it('gives a disconnected connection time to recover', async () => {
    renderHook(() => useRoomMedia({ roomId: '3', enabled: true }));
    await flush();
    act(() => calls[0].onConnectionState('connected'));

    act(() => calls[0].onConnectionState('disconnected'));
    act(() => calls[0].onConnectionState('connected'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DISCONNECT_GRACE_MS + 2000);
    });
    expect(calls).toHaveLength(1);

    act(() => calls[0].onConnectionState('disconnected'));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(DISCONNECT_GRACE_MS + 1000);
    });
    expect(calls).toHaveLength(2);
  });

  it('retries when connecting throws', async () => {
    vi.mocked(connectRoomMedia).mockRejectedValueOnce(new Error('offer refused'));
    const { result } = renderHook(() => useRoomMedia({ roomId: '3', enabled: true }));
    await flush();
    expect(result.current.status).toBe('reconnecting');

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1000);
    });
    expect(calls).toHaveLength(1);
    expect(calls[0].access.token).toBe('t2');
  });

  it('reports unavailable when the media server is not configured', async () => {
    vi.mocked(roomsApi.mediaToken).mockRejectedValue(new ApiError(503, 'unavailable'));
    const { result } = renderHook(() => useRoomMedia({ roomId: '3', enabled: true }));
    await flush();
    expect(result.current.status).toBe('unavailable');
    expect(connectRoomMedia).not.toHaveBeenCalled();
  });

  it('keeps checking and recovers when room audio becomes available again', async () => {
    vi.mocked(roomsApi.mediaToken)
      .mockRejectedValueOnce(new ApiError(503, 'unavailable'))
      .mockRejectedValueOnce(new ApiError(503, 'unavailable'));
    const { result } = renderHook(() => useRoomMedia({ roomId: '3', enabled: true }));
    await flush();
    expect(result.current.status).toBe('unavailable');

    // Still down at the next check: the message stays, without flickering.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(UNAVAILABLE_RETRY_MS);
    });
    expect(result.current.status).toBe('unavailable');
    expect(connectRoomMedia).not.toHaveBeenCalled();

    // Back up: it connects by itself.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(UNAVAILABLE_RETRY_MS);
    });
    expect(calls).toHaveLength(1);
    act(() => calls[0].onConnectionState('connected'));
    expect(result.current.status).toBe('connected');
  });

  it('stops for good when no longer allowed in the room', async () => {
    vi.mocked(roomsApi.mediaToken).mockRejectedValue(new ApiError(403, 'Join the room first.'));
    const { result } = renderHook(() => useRoomMedia({ roomId: '3', enabled: true }));
    await flush();
    await act(async () => {
      await vi.advanceTimersByTimeAsync(20_000);
    });
    expect(result.current.status).toBe('closed');
    expect(roomsApi.mediaToken).toHaveBeenCalledTimes(1);
  });

  it('closes the connection when disabled or unmounted', async () => {
    const { result, rerender, unmount } = renderHook(
      ({ enabled }) => useRoomMedia({ roomId: '3', enabled }),
      { initialProps: { enabled: true } },
    );
    await flush();
    rerender({ enabled: false });
    expect(closes[0]).toHaveBeenCalled();
    expect(result.current.status).toBe('idle');

    rerender({ enabled: true });
    await flush();
    unmount();
    expect(closes[1]).toHaveBeenCalled();
  });

  it('starts blocked audio on the next click anywhere on the page', async () => {
    const { result } = renderHook(() => useRoomMedia({ roomId: '3', enabled: true }));
    await flush();
    act(() => calls[0].onBlocked());
    expect(result.current.blocked).toBe(true);

    act(() => {
      document.body.dispatchEvent(new Event('pointerdown', { bubbles: true }));
    });
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
    expect(result.current.blocked).toBe(false);
  });

  it('plays the room at your own volume', async () => {
    renderHook(() => useRoomMedia({ roomId: '3', enabled: true }));
    await flush();
    const audio = calls[0].audio;

    act(() => roomPlayback.setVolume(0.25));
    expect(audio.volume).toBe(0.25);
    act(() => roomPlayback.toggleMute());
    expect(audio.muted).toBe(true);
    act(() => {
      roomPlayback.toggleMute();
      roomPlayback.setVolume(1);
    });
  });

  it('applies the existing mute preference before connecting to a room', async () => {
    act(() => {
      roomPlayback.setVolume(0.35);
      roomPlayback.toggleMute();
    });
    renderHook(() => useRoomMedia({ roomId: '3', enabled: true }));
    await flush();

    expect(calls[0].audio.muted).toBe(true);
    expect(calls[0].audio.volume).toBe(0.35);
    act(() => roomPlayback.toggleMute());
    expect(calls[0].audio.muted).toBe(false);
    expect(calls[0].audio.volume).toBe(0.35);
  });

  it('lets the user start blocked audio from a click', async () => {
    const { result } = renderHook(() => useRoomMedia({ roomId: '3', enabled: true }));
    await flush();
    act(() => calls[0].onBlocked());
    expect(result.current.blocked).toBe(true);

    act(() => result.current.startAudio());
    expect(result.current.blocked).toBe(false);
    expect(HTMLMediaElement.prototype.play).toHaveBeenCalled();
  });
});

describe('parseRoomMediaState', () => {
  it('reads the media server state', () => {
    const data = JSON.stringify({
      playing: true,
      position: 12.5,
      duration: 200,
      track: '',
      song: { id: 4, title: 'Hello' },
      listeners: [],
      maxDriftMs: null,
      targetMs: 250,
    });
    expect(parseRoomMediaState(data)).toEqual({
      playing: true,
      position: 12.5,
      duration: 200,
      song: { id: 4, title: 'Hello' },
      targetMs: 250,
    });
  });

  it('accepts no song yet', () => {
    expect(parseRoomMediaState('{"playing":false,"position":0,"song":null}')?.song).toBeNull();
  });

  it('ignores anything else', () => {
    expect(parseRoomMediaState('not json')).toBeNull();
    expect(parseRoomMediaState('{"playing":"yes","position":0}')).toBeNull();
    expect(parseRoomMediaState('null')).toBeNull();
  });
});
