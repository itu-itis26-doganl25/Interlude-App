// Room audio that keeps playing across the app (WBS-8.2, WBS-11.2).
//
// The room page says which room you listen to (listen) and that it is open
// (openPage). RoomListening, mounted once in the app layout, plays that room's
// audio and writes what it hears here (set), so the sound and the player bar
// carry on while you browse other pages. Leaving the room (or being removed,
// or the room closing) stops it (stopListening).
//
// Player room mode: while you listen, the player bar shows the room's song
// instead of your own queue, and only the volume is yours.

import { useSyncExternalStore } from 'react';

import type { RoomSong } from './api';
import type { RoomMediaState } from './roomMediaConnection';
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
  /** Everything the media server last said, for the room page's controls. */
  state: RoomMediaState | null;
}

/** The room you are listening to. */
export interface RoomSession {
  roomId: string;
  roomName: string;
  /** Django's song for the room, shown until the media server reports one. */
  song: RoomSong | null;
}

export interface RoomVolume {
  volume: number;
  muted: boolean;
}

let playback: RoomPlayback | null = null;
let session: RoomSession | null = null;
let pageRoomId: string | null = null;
let volume: RoomVolume = { volume: 1, muted: false };
let lastAudibleVolume = 1;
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

function sameSession(a: RoomSession | null, b: RoomSession) {
  return a !== null && a.roomId === b.roomId && a.roomName === b.roomName &&
    a.song?.id === b.song?.id && a.song?.title === b.song?.title;
}

export const roomPlayback = {
  get: () => playback,

  /** What the room audio is doing now (RoomListening writes it). */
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

  getSession: () => session,

  /** Listen to this room (another room's audio stops). */
  listen(next: RoomSession) {
    if (sameSession(session, next)) return;
    if (playback !== null && playback.roomId !== next.roomId) playback = null;
    session = { ...next };
    emit();
  },

  /** Stop listening: to this room only, or to whatever room when no id is given. */
  stopListening(roomId?: string) {
    if (session === null || (roomId !== undefined && session.roomId !== roomId)) return;
    session = null;
    playback = null;
    emit();
  },

  getPageRoomId: () => pageRoomId,

  /** The room page is open; call the returned function when it closes. */
  openPage(roomId: string) {
    pageRoomId = roomId;
    emit();
    return () => {
      if (pageRoomId !== roomId) return;
      pageRoomId = null;
      emit();
    };
  },

  getVolume: () => volume,

  setVolume(level: number) {
    if (!Number.isFinite(level)) return;
    const next = Math.min(1, Math.max(0, level));
    if (next > 0) lastAudibleVolume = next;
    volume = { volume: next, muted: next === 0 };
    emit();
  },

  toggleMute() {
    volume = volume.muted && volume.volume === 0
      ? { volume: lastAudibleVolume, muted: false }
      : { ...volume, muted: !volume.muted };
    emit();
  },
};

/** The room being listened to, or null in normal mode. */
export function useRoomPlayback(): RoomPlayback | null {
  return useSyncExternalStore(subscribe, roomPlayback.get, roomPlayback.get);
}

/** The room you chose to listen to, or null. */
export function useRoomSession(): RoomSession | null {
  return useSyncExternalStore(subscribe, roomPlayback.getSession, roomPlayback.getSession);
}

/** The id of the room whose page is open, or null on other pages. */
export function useRoomPageId(): string | null {
  return useSyncExternalStore(subscribe, roomPlayback.getPageRoomId, roomPlayback.getPageRoomId);
}

/** Your volume for room audio. */
export function useRoomVolume(): RoomVolume {
  return useSyncExternalStore(subscribe, roomPlayback.getVolume, roomPlayback.getVolume);
}
