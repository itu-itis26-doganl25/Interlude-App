// Player room mode (WBS-8.2, WBS-11.2): while you are in a room, the player bar
// shows the room's song instead of your own queue, and only the volume is
// yours. The room page writes here; the player bar and the room audio read it.

import { useSyncExternalStore } from 'react';

import type { RoomSong } from './api';
import type { RoomMediaStatus } from './useRoomMedia';

export interface RoomPlayback {
  roomId: string;
  roomName: string;
  song: RoomSong | null;
  playing: boolean;
  /** Seconds. */
  position: number;
  /** Seconds, 0 if unknown. */
  duration: number;
  status: RoomMediaStatus;
}

export interface RoomVolume {
  volume: number;
  muted: boolean;
}

let playback: RoomPlayback | null = null;
let volume: RoomVolume = { volume: 1, muted: false };
const listeners = new Set<() => void>();

function emit() {
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void) {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export const roomPlayback = {
  get: () => playback,

  /** The room you are in now, or null when you leave it (normal player again). */
  set(next: RoomPlayback | null) {
    playback = next;
    emit();
  },

  /** Clears room mode, but only if it is still this room's. */
  clear(roomId: string) {
    if (playback?.roomId !== roomId) return;
    playback = null;
    emit();
  },

  getVolume: () => volume,

  setVolume(level: number) {
    volume = { volume: Math.min(1, Math.max(0, level)), muted: false };
    emit();
  },

  toggleMute() {
    volume = { ...volume, muted: !volume.muted };
    emit();
  },
};

/** The room being listened to, or null in normal mode. */
export function useRoomPlayback(): RoomPlayback | null {
  return useSyncExternalStore(subscribe, roomPlayback.get, roomPlayback.get);
}

/** Your volume for room audio. */
export function useRoomVolume(): RoomVolume {
  return useSyncExternalStore(subscribe, roomPlayback.getVolume, roomPlayback.getVolume);
}
