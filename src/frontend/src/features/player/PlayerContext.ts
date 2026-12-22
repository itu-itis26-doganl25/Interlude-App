// Owner: B (Lara Doğan). Shared playback context (WBS-8.2).

import { createContext, useContext } from 'react';

import type { RepeatMode } from '../../lib/analytics/playbackRecovery';

import type {
  PlaybackQueue,
  PlaybackStatus,
  PlayerTrack,
} from './types';

export interface PlayerContextValue {
  userId?: string;
  queue: PlaybackQueue;
  track: PlayerTrack | null;
  status: PlaybackStatus;
  position: number;
  duration: number;
  volume: number;
  muted: boolean;
  error: string;
  /** off, repeat the queue (all) or repeat the current song (one). */
  repeat: RepeatMode;
  /** The queue plays in a random order after the current song. */
  shuffle: boolean;

  playTracks: (
    tracks: readonly PlayerTrack[],
    startIndex?: number,
    startPosition?: number,
  ) => void;

  enqueue: (tracks: readonly PlayerTrack[]) => void;
  remove: (index: number) => void;
  play: () => void;
  pause: () => void;
  next: () => void;
  previous: () => void;
  seek: (seconds: number) => void;
  setVolume: (volume: number) => void;
  toggleMute: () => void;
  setRepeat: (mode: RepeatMode) => void;
  setShuffle: (on: boolean) => void;
  retry: () => void;
}

export const PlayerContext =
  createContext<PlayerContextValue | null>(null);

export function usePlayer(): PlayerContextValue {
  const context = useContext(PlayerContext);

  if (!context) {
    throw new Error('usePlayer requires PlayerProvider.');
  }

  return context;
}
