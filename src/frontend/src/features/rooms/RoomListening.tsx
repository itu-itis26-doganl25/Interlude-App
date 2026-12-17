// Keeps the room's audio playing while you use the rest of the app
// (WBS-8.2, WBS-11.2). Mounted once in the app layout, it plays the room you
// listen to (see roomPlayback.ts) and publishes what it hears to the player bar.
//
// Away from the room page it also keeps a room socket open, so you stay in
// the room (a closed socket means leaving after ROOM_RECONNECT_GRACE_SECONDS),
// hears when you are removed or the room closes, and, for the host and
// co-hosts, moves on to the next queued song when one ends (the room page
// does that while open).
// Playing your own music away from the room page leaves the room.

import { useCallback, useContext, useEffect, useRef, useState } from 'react';

import { useSession } from '../../auth/SessionContext';
import { PlayerContext } from '../player/PlayerContext';
import { roomsApi } from './api';
import type { RoomSong } from './api';
import { songEnded } from './roomMediaConnection';
import type { RoomMediaState } from './roomMediaConnection';
import { roomPlayback, useRoomPageId, useRoomSession } from './roomPlayback';
import { useRoomMedia } from './useRoomMedia';
import { useRoomSocket } from './useRoomSocket';
import type { RoomSocketMessage } from './useRoomSocket';

export function RoomListening() {
  const session = useRoomSession();
  const pageRoomId = useRoomPageId();
  const { session: auth } = useSession();
  const userId = auth.status === 'authenticated' ? auth.userId : null;
  const player = useContext(PlayerContext);

  const roomId = session?.roomId ?? '';
  const listening = session !== null && userId !== null;
  const away = listening && pageRoomId !== roomId;
  const { status, state } = useRoomMedia({ roomId, enabled: listening });

  // Signed out: nothing to listen to. Unmounted (the layout went away): stop.
  useEffect(() => {
    if (session !== null && userId === null) roomPlayback.stopListening();
  }, [session, userId]);
  useEffect(() => () => roomPlayback.stopListening(), []);

  // The media server no longer lets you in: you left, were removed, or the room closed.
  useEffect(() => {
    if (session !== null && status === 'closed') roomPlayback.stopListening(session.roomId);
  }, [session, status]);

  // Player room mode: the player bar follows the room while you listen.
  const roomName = session?.roomName ?? '';
  const fallbackSong = session?.song ?? null;
  useEffect(() => {
    if (!listening) return;
    roomPlayback.set({
      roomId,
      roomName,
      song: state?.song ?? fallbackSong,
      playing: state?.playing ?? false,
      position: state?.position ?? 0,
      duration: state?.song ? state.duration : 0,
      status,
      state,
    });
  }, [listening, roomId, roomName, fallbackSong, state, status]);

  // On the room page the room wins: your own music pauses. Away from it,
  // starting your own music means you are done with the room: you leave it.
  const playerStatus = player?.status;
  const pausePlayer = player?.pause;
  useEffect(() => {
    if (!listening || (playerStatus !== 'playing' && playerStatus !== 'loading')) return;
    if (!away) {
      pausePlayer?.();
      return;
    }
    roomPlayback.stopListening(roomId);
    roomsApi.leave(roomId).catch(() => {
      // Not in the room any more, or offline: the server lets you go after
      // the reconnect grace period anyway, now that no socket is open.
    });
  }, [listening, away, roomId, playerStatus, pausePlayer]);

  // Away from the room page: stay in the room and follow what matters.
  const [isHost, setIsHost] = useState(false);
  const [isCohost, setIsCohost] = useState(false);
  const [queueLength, setQueueLength] = useState(0);
  useEffect(() => {
    setIsHost(false);
    setIsCohost(false);
    setQueueLength(0);
  }, [roomId]);

  const handleMessage = useCallback(({ type, payload }: RoomSocketMessage) => {
    switch (type) {
      case 'room.snapshot': {
        const host = payload.host as { id?: number } | undefined;
        setIsHost(host !== undefined && String(host.id) === userId);
        const participants = Array.isArray(payload.participants) ? payload.participants : [];
        setIsCohost(participants.some((item: { user?: { id?: number }; is_cohost?: boolean }) =>
          String(item.user?.id) === userId && item.is_cohost === true));
        setQueueLength(Array.isArray(payload.queue) ? payload.queue.length : 0);
        break;
      }
      case 'participant.cohost': {
        const user = payload.user as { id?: number } | undefined;
        if (user !== undefined && String(user.id) === userId) {
          setIsCohost(payload.is_cohost === true);
        }
        break;
      }
      case 'host.changed': {
        const host = payload.host as { id?: number } | undefined;
        const mine = host !== undefined && String(host.id) === userId;
        setIsHost(mine);
        if (mine) setIsCohost(false);
        break;
      }
      case 'queue.changed':
        setQueueLength(Array.isArray(payload.queue) ? payload.queue.length : 0);
        break;
      case 'playback.changed': {
        const current = roomPlayback.getSession();
        if (current && current.roomId === roomId) {
          roomPlayback.listen({ ...current, song: (payload.song as RoomSong | null) ?? null });
        }
        break;
      }
      case 'room.closed':
      case 'room.removed':
        roomPlayback.stopListening(roomId);
        break;
      default:
        break;
    }
  }, [roomId, userId]);

  const handleClose = useCallback(() => {
    // 4401, 4403 or 4404: signed out, no longer in the room, or it closed.
    roomPlayback.stopListening(roomId);
  }, [roomId]);

  const { send } = useRoomSocket({
    roomId,
    enabled: away,
    onMessage: handleMessage,
    onClose: handleClose,
  });

  // The host's and co-hosts' room pages move on when a song ends; away from
  // the page, this does. `after` makes Django move on once, whoever says it.
  const controlsMusic = isHost || isCohost;
  const previous = useRef<RoomMediaState | null>(null);
  useEffect(() => {
    const prev = previous.current;
    previous.current = state;
    if (away && controlsMusic && queueLength > 0 && prev?.song && songEnded(prev, state)) {
      send('playback.next', { after: prev.song.id });
    }
  }, [away, controlsMusic, queueLength, state, send]);

  return null;
}
