// Room audio for the room page (#101, WBS-11.2): connects to the media server
// while `enabled`, plays the room's audio and exposes the playback state from
// the data channel. Reconnects with a fresh token if the connection drops.

import { useCallback, useEffect, useRef, useState } from 'react';

import { ApiError } from '../../lib/api/client';
import { tabAudioOutput } from '../../lib/audio/tabAudioOutput';
import type { AudioOutput } from '../../lib/audio/tabAudioOutput';
import { roomsApi } from './api';
import {
  connectRoomMedia,
  tryPlay,
  type RoomMediaConnection,
  type RoomMediaState,
} from './roomMediaConnection';
import { useRoomVolume } from './roomPlayback';

export type RoomMediaStatus =
  | 'idle'          // not enabled
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'unavailable'   // the media server is not configured or not reachable (503); retried
  | 'closed';       // not allowed (left the room, room closed): no retry

interface RoomMediaOptions {
  roomId: string;
  enabled: boolean;
}

const MAX_RECONNECT_DELAY = 10_000;
/** While room audio is unavailable, ask again this often: it may come back. */
export const UNAVAILABLE_RETRY_MS = 15_000;
/** A 'disconnected' connection often recovers by itself; give it this long. */
export const DISCONNECT_GRACE_MS = 5_000;
const TERMINAL_STATUSES = [401, 403, 404];

export function useRoomMedia({ roomId, enabled }: RoomMediaOptions) {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const outputRef = useRef<AudioOutput | null>(null);
  const [status, setStatus] = useState<RoomMediaStatus>('idle');
  const [state, setState] = useState<RoomMediaState | null>(null);
  const [blocked, setBlocked] = useState(false);
  const { volume, muted } = useRoomVolume();

  useEffect(() => {
    if (!enabled) {
      setStatus('idle');
      setState(null);
      return;
    }

    if (!audioRef.current) audioRef.current = new Audio();
    const audio = audioRef.current;
    const output = tabAudioOutput.register(audio, true);
    outputRef.current = output;
    output.setActive(true);

    let active = true;
    let attempt = 0;        // reconnects since the last good connection
    let unavailable = false; // the last answer was 503: keep saying so while retrying
    let generation = 0;     // ignores events from connections we gave up on
    let connection: RoomMediaConnection | null = null;
    let retryTimer: ReturnType<typeof setTimeout> | undefined;
    let dropTimer: ReturnType<typeof setTimeout> | undefined;

    function clearTimers() {
      clearTimeout(retryTimer);
      clearTimeout(dropTimer);
      retryTimer = undefined;
      dropTimer = undefined;
    }

    function reconnect() {
      if (!active) return;
      generation += 1;
      connection?.close();
      connection = null;
      clearTimers();
      setStatus('reconnecting');
      const delay = Math.min(1000 * 2 ** Math.min(attempt, 4), MAX_RECONNECT_DELAY);
      attempt += 1;
      retryTimer = setTimeout(connect, delay);
    }

    async function connect() {
      if (!active) return;
      const mine = ++generation;
      if (!unavailable) setStatus(attempt === 0 ? 'connecting' : 'reconnecting');

      // Tokens only last long enough to connect, so get a new one every time.
      let access;
      try {
        access = await roomsApi.mediaToken(roomId);
      } catch (error) {
        if (!active || mine !== generation) return;
        if (error instanceof ApiError && TERMINAL_STATUSES.includes(error.status)) {
          setStatus('closed');
        } else if (error instanceof ApiError && error.status === 503) {
          // Not configured or not reachable right now: try again later, so the
          // audio comes back by itself once the media server does.
          unavailable = true;
          setStatus('unavailable');
          clearTimers();
          retryTimer = setTimeout(connect, UNAVAILABLE_RETRY_MS);
        } else {
          reconnect();
        }
        return;
      }
      if (!active || mine !== generation) return;
      if (unavailable) {
        unavailable = false;
        setStatus('reconnecting');
      }

      try {
        const opened = await connectRoomMedia({
          roomId,
          access,
          audio,
          onState: (next) => {
            if (active && mine === generation) setState(next);
          },
          onBlocked: () => {
            if (active && mine === generation) setBlocked(true);
          },
          onConnectionState: (pcState) => {
            if (!active || mine !== generation) return;
            if (pcState === 'connected') {
              attempt = 0;
              clearTimeout(dropTimer);
              dropTimer = undefined;
              setStatus('connected');
            } else if (pcState === 'failed' || pcState === 'closed') {
              reconnect();
            } else if (pcState === 'disconnected' && dropTimer === undefined) {
              dropTimer = setTimeout(reconnect, DISCONNECT_GRACE_MS);
            }
          },
        });
        if (!active || mine !== generation) {
          opened.close();
          return;
        }
        connection = opened;
      } catch {
        if (active && mine === generation) reconnect();
      }
    }

    void connect();

    return () => {
      active = false;
      clearTimers();
      connection?.close();
      connection = null;
      audio.pause();
      audio.srcObject = null;
      output.dispose();
      if (outputRef.current === output) outputRef.current = null;
      setBlocked(false);
    };
  }, [roomId, enabled]);

  // Run after the connection effect creates the audio element, including
  // when the user enters another room with audio already muted.
  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
    outputRef.current?.setMuted(muted);
  }, [roomId, volume, muted, enabled]);

  /** Browsers only start audio after a user action: call this from one. */
  const startAudio = useCallback(() => {
    const audio = audioRef.current;
    if (!audio) return;
    setBlocked(false);
    tryPlay(audio, () => setBlocked(true));
  }, []);

  // Autoplay was refused: start the audio on the next click or key press
  // anywhere on the page, instead of asking for a dedicated button.
  useEffect(() => {
    if (!blocked) return;
    const unlock = () => startAudio();
    document.addEventListener('pointerdown', unlock, true);
    document.addEventListener('keydown', unlock, true);
    return () => {
      document.removeEventListener('pointerdown', unlock, true);
      document.removeEventListener('keydown', unlock, true);
    };
  }, [blocked, startAudio]);

  return { status, state, blocked, startAudio };
}
