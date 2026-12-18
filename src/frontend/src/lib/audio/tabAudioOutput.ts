// A browser origin should have one audible Interlude tab at a time.
// Web Locks serialize access; the storage lease is a fallback for browsers
// or insecure deployments without Web Locks. Neither changes room membership,
// playback position, nor the listener's own volume/mute setting.

import { useSyncExternalStore } from 'react';

const LOCK_NAME = 'interlude-audio-output';
const STORAGE_KEY = 'interlude:audio-output-owner';
const LEASE_MS = 15_000;
const HEARTBEAT_MS = 2_000;

type Acquire = (onOwnership: (owned: boolean) => void) => () => void;
type AudioTarget = Pick<HTMLMediaElement, 'muted'>;

export interface AudioOutput {
  setActive: (active: boolean) => void;
  setMuted: (muted: boolean) => void;
  dispose: () => void;
}

interface OutputState {
  audio: AudioTarget;
  active: boolean;
  muted: boolean;
}

interface Lease {
  owner: string;
  expires: number;
}

function acquireStorageLease(onOwnership: (owned: boolean) => void): () => void {
  let storage: Storage;
  try {
    storage = window.localStorage;
    // Some browsers expose localStorage but deny operations.
    storage.getItem(STORAGE_KEY);
  } catch {
    // No cross-tab coordination mechanism is available.
    onOwnership(true);
    return () => {};
  }

  const owner = globalThis.crypto?.randomUUID?.() ?? `${Date.now()}-${Math.random()}`;
  let stopped = false;
  let suspended = false;
  let owns = false;
  function read(): Lease | null {
    let value: unknown;
    try {
      value = JSON.parse(storage.getItem(STORAGE_KEY) ?? 'null');
    } catch (error) {
      if (error instanceof SyntaxError) return null;
      throw error;
    }
    if (value && typeof value === 'object' && 'owner' in value &&
      typeof value.owner === 'string' && 'expires' in value && typeof value.expires === 'number') {
      return { owner: value.owner, expires: value.expires };
    }
    return null;
  }

  function update(next: boolean) {
    if (next === owns) return;
    owns = next;
    onOwnership(next);
  }

  function tick() {
    if (stopped || suspended) return;
    try {
      const current = read();
      const now = Date.now();
      if (current?.owner !== owner && current && current.expires > now) {
        update(false);
        return;
      }
      storage.setItem(STORAGE_KEY, JSON.stringify({ owner, expires: now + LEASE_MS }));
      update(read()?.owner === owner);
    } catch {
      // Do not break playback when storage is disabled.
      update(true);
    }
  }

  function release() {
    update(false);
    try {
      if (read()?.owner === owner) storage.removeItem(STORAGE_KEY);
    } catch {
      // A blocked storage backend cannot be cleaned up.
    }
  }

  function onStorage(event: StorageEvent) {
    if (event.key === STORAGE_KEY || event.key === null) tick();
  }

  function onHide() {
    suspended = true;
    release();
  }

  function onShow() {
    suspended = false;
    tick();
  }

  window.addEventListener('storage', onStorage);
  window.addEventListener('pagehide', onHide);
  window.addEventListener('pageshow', onShow);
  const timer = window.setInterval(tick, HEARTBEAT_MS);
  tick();

  return () => {
    stopped = true;
    window.clearInterval(timer);
    window.removeEventListener('storage', onStorage);
    window.removeEventListener('pagehide', onHide);
    window.removeEventListener('pageshow', onShow);
    release();
  };
}

function acquireTabLock(onOwnership: (owned: boolean) => void): () => void {
  const locks = typeof navigator === 'undefined' ? undefined : navigator.locks;
  if (!locks) return acquireStorageLease(onOwnership);

  const controller = new AbortController();
  let stopped = false;
  let unlock: (() => void) | undefined;
  let stopFallback: (() => void) | undefined;
  try {
    void locks.request(LOCK_NAME, { mode: 'exclusive', signal: controller.signal }, () => {
      if (stopped) return;
      return new Promise<void>((resolve) => {
        unlock = resolve;
        onOwnership(true);
      });
    }).catch(() => {
      if (!stopped) stopFallback = acquireStorageLease(onOwnership);
    });
  } catch {
    stopFallback = acquireStorageLease(onOwnership);
  }

  return () => {
    stopped = true;
    onOwnership(false);
    controller.abort();
    unlock?.();
    stopFallback?.();
  };
}

/** One instance per tab; multiple audio elements in that tab share its lock. */
export function createAudioOutputCoordinator(acquire: Acquire = acquireTabLock) {
  const outputs = new Set<OutputState>();
  const listeners = new Set<() => void>();
  let owns = false;
  let waiting = false;
  let stop: (() => void) | undefined;
  let generation = 0;

  function apply() {
    const anyActive = [...outputs].some((output) => output.active);
    for (const output of outputs) {
      output.audio.muted = output.muted || !output.active || !owns;
    }
    const next = anyActive && !owns;
    if (next !== waiting) {
      waiting = next;
      listeners.forEach((listener) => listener());
    }
  }

  function reconcile() {
    const demanded = [...outputs].some((output) => output.active);
    if (demanded && !stop) {
      const current = ++generation;
      owns = false;
      apply(); // silence the new output BEFORE it starts asking for the lock
      stop = acquire((owned) => {
        if (current !== generation) return;
        owns = owned;
        apply();
      });
    } else if (!demanded && stop) {
      ++generation;
      owns = false;
      apply(); // mute before letting the next tab start
      const release = stop;
      stop = undefined;
      release();
    }
    apply();
  }

  return {
    register(audio: AudioTarget, muted: boolean): AudioOutput {
      const output = { audio, active: false, muted };
      outputs.add(output);
      apply();
      return {
        setActive(active) {
          if (!outputs.has(output) || output.active === active) return;
          output.active = active;
          reconcile();
        },
        setMuted(muted) {
          if (!outputs.has(output)) return;
          output.muted = muted;
          apply();
        },
        dispose() {
          if (!outputs.delete(output)) return;
          audio.muted = true;
          reconcile();
        },
      };
    },
    getWaiting: () => waiting,
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
  };
}

export const tabAudioOutput = createAudioOutputCoordinator();

/** True while another tab owns the audio output. */
export function useAudioOutputWaiting() {
  return useSyncExternalStore(
    tabAudioOutput.subscribe, tabAudioOutput.getWaiting, tabAudioOutput.getWaiting,
  );
}
