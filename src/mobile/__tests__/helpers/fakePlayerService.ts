import type { PlayerService } from '@/services/playerService';

export function createFakePlayerService() {
  const progressCbs = new Set<(ms: number) => void>();
  const endedCbs = new Set<() => void>();
  const errorCbs = new Set<(message: string) => void>();
  const playingCbs = new Set<(playing: boolean) => void>();

  const service = {
    load: jest.fn(),
    play: jest.fn(),
    pause: jest.fn(),
    seek: jest.fn(),
    prefetch: jest.fn(),
    stop: jest.fn(),
    onError: jest.fn((cb: (message: string) => void) => {
      errorCbs.add(cb);
      return () => errorCbs.delete(cb);
    }),
    onPlayingChange: jest.fn((cb: (playing: boolean) => void) => {
      playingCbs.add(cb);
      return () => playingCbs.delete(cb);
    }),
    emitError: (message: string) => errorCbs.forEach((cb) => cb(message)),
    emitPlayingChange: (playing: boolean) => playingCbs.forEach((cb) => cb(playing)),
    onProgress: jest.fn((cb: (ms: number) => void) => {
      progressCbs.add(cb);
      return () => progressCbs.delete(cb);
    }),
    onEnded: jest.fn((cb: () => void) => {
      endedCbs.add(cb);
      return () => endedCbs.delete(cb);
    }),
    emitProgress: (ms: number) => progressCbs.forEach((cb) => cb(ms)),
    emitEnded: () => endedCbs.forEach((cb) => cb()),
  };

  return service satisfies PlayerService & Record<string, unknown>;
}