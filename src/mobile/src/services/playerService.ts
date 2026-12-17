import type { Song } from '@/types/models';

/**
 * The audio engine behind the player. The mock below only simulates time;
 * WBS-14.3 can swap in a real engine (expo-audio, streaming URLs) without
 * touching PlayerProvider.
 */
export interface PlayerService {
  load(song: Song): void;
  play(): void;
  pause(): void;
  seek(positionMs: number): void;
  /** Stops for good: nothing is left loaded or shown on the lock screen. */
  stop(): void;
  /**
   * The songs likely to play next, nearest first; each call replaces the list.
   * A real engine downloads the audio of the nearest ones. This never counts as a listen.
   */
  prefetch(songs: Song[]): void;
  onProgress(callback: (positionMs: number) => void): () => void;
  onEnded(callback: () => void): () => void;
  /** The song could not be played; the message is shown to the user. */
  onError(callback: (message: string) => void): () => void;
  /** Paused or resumed outside the app, for example on the lock screen. */
  onPlayingChange(callback: (playing: boolean) => void): () => void;
}

export function createMockPlayerService({ tickMs = 1000 }: { tickMs?: number } = {}): PlayerService {
  const progressListeners = new Set<(positionMs: number) => void>();
  const endedListeners = new Set<() => void>();
  let durationMs = 0;
  let positionMs = 0;
  let timer: ReturnType<typeof setInterval> | null = null;

  const stopTimer = () => {
    if (timer !== null) {
      clearInterval(timer);
      timer = null;
    }
  };

  const tick = () => {
    positionMs = Math.min(positionMs + tickMs, durationMs);
    progressListeners.forEach((listener) => listener(positionMs));
    if (positionMs >= durationMs) {
      stopTimer();
      endedListeners.forEach((listener) => listener());
    }
  };

  return {
    load(song) {
      stopTimer();
      durationMs = song.durationMs;
      positionMs = 0;
    },
    play() {
      if (timer !== null || durationMs <= 0) return;
      timer = setInterval(tick, tickMs);
    },
    pause() {
      stopTimer();
    },
    seek(ms) {
      positionMs = Math.min(Math.max(ms, 0), durationMs);
    },
    stop() {
      stopTimer();
      durationMs = 0;
      positionMs = 0;
    },
    prefetch() {
      // The mock has no audio to download.
    },
    // The mock never fails and has no outside controls.
    onError: () => () => {},
    onPlayingChange: () => () => {},
    onProgress(callback) {
      progressListeners.add(callback);
      return () => {
        progressListeners.delete(callback);
      };
    },
    onEnded(callback) {
      endedListeners.add(callback);
      return () => {
        endedListeners.delete(callback);
      };
    },
  };
}
