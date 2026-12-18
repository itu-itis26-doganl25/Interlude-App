import { afterEach, describe, expect, it, vi } from 'vitest';
import { createAudioOutputCoordinator } from '../../src/lib/audio/tabAudioOutput';

/** A small FIFO exclusive lock server shared by simulated browser tabs. */
function exclusiveLock() {
  const queued: { grant: (value: boolean) => void }[] = [];
  let holder: (typeof queued)[number] | null = null;
  const acquire = vi.fn((grant: (value: boolean) => void) => {
    const request = { grant };
    if (holder === null) {
      holder = request;
      grant(true);
    } else {
      queued.push(request);
    }
    return () => {
      if (holder === request) {
        grant(false);
        holder = queued.shift() ?? null;
        holder?.grant(true);
      } else {
        const index = queued.indexOf(request);
        if (index >= 0) queued.splice(index, 1);
      }
    };
  });
  return acquire;
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.removeItem('interlude:audio-output-owner');
});

describe('cross-tab audio ownership', () => {
  it('keeps the second tab silent and transfers audio when the owner stops', () => {
    const lock = exclusiveLock();
    const first = createAudioOutputCoordinator(lock);
    const second = createAudioOutputCoordinator(lock);
    const audio1 = { muted: false };
    const audio2 = { muted: false };
    const one = first.register(audio1, false);
    const two = second.register(audio2, false);
    one.setActive(true);
    two.setActive(true);

    expect(audio1.muted).toBe(false);
    expect(audio2.muted).toBe(true);
    expect(second.getWaiting()).toBe(true);

    two.setMuted(true);
    two.setMuted(false);
    expect(audio2.muted).toBe(true); // Unmute must not bypass the lock.

    one.setActive(false);
    expect(audio1.muted).toBe(true);
    expect(audio2.muted).toBe(false);
    expect(second.getWaiting()).toBe(false);
    one.dispose();
    two.dispose();
  });

  it('preserves a waiting tab’s personal mute preference on handoff', () => {
    const lock = exclusiveLock();
    const first = createAudioOutputCoordinator(lock);
    const second = createAudioOutputCoordinator(lock);
    const audio1 = { muted: false };
    const audio2 = { muted: false };
    const one = first.register(audio1, false);
    const two = second.register(audio2, true);
    one.setActive(true);
    two.setActive(true);
    one.dispose();

    expect(audio2.muted).toBe(true);
    expect(second.getWaiting()).toBe(false);
    two.setMuted(false);
    expect(audio2.muted).toBe(false);
    two.dispose();
  });

  it('shares the lock between the room and personal player within one tab', () => {
    const lock = exclusiveLock();
    const first = createAudioOutputCoordinator(lock);
    const second = createAudioOutputCoordinator(lock);
    const personal = first.register({ muted: false }, false);
    const room = first.register({ muted: false }, false);
    const other = { muted: false };
    const waiting = second.register(other, false);
    personal.setActive(true);
    room.setActive(true);
    waiting.setActive(true);
    expect(lock).toHaveBeenCalledTimes(2);
    personal.dispose();
    expect(other.muted).toBe(true);
    room.dispose();
    expect(other.muted).toBe(false);
    waiting.dispose();
  });

  it('cancels a waiting tab that stops listening before its turn', () => {
    const lock = exclusiveLock();
    const one = createAudioOutputCoordinator(lock).register({ muted: false }, false);
    const waiting = { muted: false };
    const two = createAudioOutputCoordinator(lock).register(waiting, false);
    const next = { muted: false };
    const three = createAudioOutputCoordinator(lock).register(next, false);
    one.setActive(true);
    two.setActive(true);
    three.setActive(true);
    two.dispose();
    one.dispose();
    expect(waiting.muted).toBe(true);
    expect(next.muted).toBe(false);
    three.dispose();
  });

  it('waits for the real Web Locks callback before unmuting', async () => {
    let grant: (() => Promise<unknown>) | undefined;
    const request = vi.fn((_name: string, _options: unknown, callback: () => Promise<unknown>) => {
      grant = callback;
      return new Promise<void>(() => {});
    });
    vi.stubGlobal('navigator', { locks: { request } });
    const target = { muted: false };
    const output = createAudioOutputCoordinator().register(target, false);
    output.setActive(true);
    expect(request).toHaveBeenCalledWith('interlude-audio-output',
      expect.objectContaining({ mode: 'exclusive' }), expect.any(Function));
    expect(target.muted).toBe(true);
    const done = grant?.();
    expect(target.muted).toBe(false);
    output.dispose();
    await done;
    expect(target.muted).toBe(true);
  });

  it('honors a storage lease from another tab when Web Locks are unavailable', () => {
    vi.useFakeTimers();
    vi.stubGlobal('navigator', {});
    const key = 'interlude:audio-output-owner';
    localStorage.setItem(key, JSON.stringify({ owner: 'other', expires: Date.now() + 15_000 }));
    const target = { muted: false };
    const output = createAudioOutputCoordinator().register(target, false);
    output.setActive(true);
    expect(target.muted).toBe(true);
    localStorage.removeItem(key);
    window.dispatchEvent(new StorageEvent('storage', { key }));
    expect(target.muted).toBe(false);
    output.dispose();
    expect(localStorage.getItem(key)).toBeNull();
  });
});
