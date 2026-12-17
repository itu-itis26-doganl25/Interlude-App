import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useAuth } from '@/providers/AuthProvider';
import { usePlayer } from '@/providers/PlayerProvider';
import {
  createRoomConnection,
  listeningService,
  RoomError,
  roomService,
  type RoomErrorCode,
} from '@/services';
import {
  ALL_ROOM_FEATURES,
  type ConnectionStatus,
  type RoomConnection,
  type RoomEvent,
} from '@/services/roomConnection';
import type {
  JoinRequest,
  Room,
  RoomMember,
  RoomMessage,
  RoomPlayback,
  Song,
} from '@/types/models';

export type RoomStatus =
  | 'connecting'
  | 'pending_approval'
  | 'live'
  | 'reconnecting'
  | 'declined'
  | 'kicked'
  | 'banned'
  | 'ended'
  | 'error';

export type RoomJoinErrorCode = 'room_private' | 'room_not_found' | 'room_full' | 'network';

interface RoomViewState {
  status: RoomStatus;
  errorCode: RoomJoinErrorCode | null;
  commandError: RoomErrorCode | null;
  historyError: boolean;
  room: Room | null;
  members: RoomMember[];
  queue: Song[];
  playback: RoomPlayback | null;
  messages: RoomMessage[];
  joinRequests: JoinRequest[];
}

const INITIAL_STATE: RoomViewState = {
  status: 'connecting',
  errorCode: null,
  commandError: null,
  historyError: false,
  room: null,
  members: [],
  queue: [],
  playback: null,
  messages: [],
  joinRequests: [],
};

const MESSAGE_MAX = 300;
const TICK_MS = 500;
/** A song replaced this close to its end counts as heard to the end. */
const END_TOLERANCE_MS = 2000;

/** `offsetMs` is how far the server clock is ahead of the device clock. */
function positionOf(playback: RoomPlayback | null, offsetMs: number): number {
  if (!playback?.song) return 0;
  const position = playback.isPlaying && playback.audible !== false
    ? playback.positionMs + Date.now() + offsetMs - Date.parse(playback.updatedAt)
    : playback.positionMs;
  return Math.min(Math.max(position, 0), playback.song.durationMs);
}

/** Later lists win when two messages share an id. */
function mergeMessages(...lists: RoomMessage[][]): RoomMessage[] {
  const byId = new Map<string, RoomMessage>();
  lists.forEach((list) => list.forEach((message) => byId.set(message.id, message)));
  return [...byId.values()].sort((a, b) => a.sentAt.localeCompare(b.sentAt));
}

/** Measures how long the user actually hears each song in the room. */
function createListenTracker(roomId: string) {
  let listen: {
    song: Song;
    startedAt: string;
    heardMs: number;
    /** null while the user hears nothing: paused or reconnecting. */
    resumedAt: number | null;
  } | null = null;

  const pause = () => {
    if (!listen || listen.resumedAt === null) return;
    listen.heardMs += Date.now() - listen.resumedAt;
    listen.resumedAt = null;
  };

  const close = (skipped: boolean) => {
    pause();
    const done = listen;
    listen = null;
    if (!done || done.heardMs <= 0) return;
    try {
      void Promise.resolve(
        listeningService.report({
          songId: done.song.id,
          roomId,
          startedAt: done.startedAt,
          durationListenedMs: Math.min(done.heardMs, done.song.durationMs),
          skipped,
        }),
      ).catch(() => {});
    } catch {
      // Reporting must never disturb the room.
    }
  };

  /** Pass the song the user is hearing right now, or null for silence. */
  const hear = (song: Song | null) => {
    if (!song) {
      pause();
      return;
    }
    if (!listen) {
      listen = { song, startedAt: new Date().toISOString(), heardMs: 0, resumedAt: Date.now() };
      const { startedAt } = listen;
      try {
        void Promise.resolve(
          listeningService.reportStart({ songId: song.id, roomId, startedAt }),
        ).catch(() => {});
      } catch {
        // Reporting must never disturb the room.
      }
    } else if (listen.resumedAt === null) {
      listen.resumedAt = Date.now();
    }
  };

  return { hear, close };
}

export function useRoom(
  roomId: string,
  inviteToken?: string,
  options?: { connection?: RoomConnection },
) {
  const { user } = useAuth();
  const { clear } = usePlayer();
  const userId = user?.id ?? '';

  const [connection] = useState(() => options?.connection ?? createRoomConnection());
  const [state, setState] = useState<RoomViewState>(INITIAL_STATE);
  const features = connection.features ?? ALL_ROOM_FEATURES;
  const [positionMs, setPositionMs] = useState(0);
  const [attempt, setAttempt] = useState(0);

  // Refs let connection callbacks and actions always see current values.
  const stateRef = useRef(state);
  const userIdRef = useRef(userId);
  const clearPlayerRef = useRef(clear);
  const sessionRef = useRef<{ isOpen(): boolean; leave(): void } | null>(null);

  useEffect(() => {
    userIdRef.current = userId;
    clearPlayerRef.current = clear;
  }, [userId, clear]);

  const apply = useCallback((patch: Partial<RoomViewState>) => {
    stateRef.current = { ...stateRef.current, ...patch };
    setState(stateRef.current);
  }, []);

  useEffect(() => {
    /** True once the connection is given up: left, ended or removed. */
    let finished = false;
    let hasBeenLive = false;
    let offsetMs = 0;
    /** Position at the moment the connection dropped. */
    let droppedAt: number | null = null;
    let historyRequest = 0;
    /** Ids received live since the latest history request. */
    let receivedLive = new Set<string>();
    const tracker = createListenTracker(roomId);

    apply(INITIAL_STATE);
    setPositionMs(0);

    const syncListen = () => {
      const { status, playback } = stateRef.current;
      // Without a position nothing is heard here, so nothing is counted.
      const audible =
        features.position && status === 'live' && playback?.isPlaying && playback.audible !== false;
      tracker.hear(audible ? playback.song : null);
    };

    const applyPlayback = (next: RoomPlayback, patch: Partial<RoomViewState> = {}) => {
      const previous = stateRef.current.playback;
      const previousPosition = droppedAt ?? positionOf(previous, offsetMs);
      const nextOffset = Date.parse(next.serverTime) - Date.now();
      const nextPosition = positionOf(next, nextOffset);

      if (previous?.song) {
        const remaining = previous.song.durationMs - previousPosition;
        const changed = next.song?.id !== previous.song.id;
        const restarted =
          !changed && remaining <= END_TOLERANCE_MS && nextPosition < previousPosition;
        if (changed || restarted) tracker.close(remaining > END_TOLERANCE_MS);
      }

      offsetMs = nextOffset;
      droppedAt = null;
      apply({ ...patch, playback: next });
      setPositionMs(nextPosition);
      syncListen();
    };

    const loadHistory = () => {
      const request = ++historyRequest;
      receivedLive = new Set();
      const isStale = () => finished || request !== historyRequest;

      roomService.getMessages(roomId).then(
        (history) => {
          if (isStale()) return;
          const { messages } = stateRef.current;
          // History beats what we had, but not what arrived while it was loading.
          apply({
            messages: mergeMessages(
              messages,
              history,
              messages.filter((m) => receivedLive.has(m.id)),
            ),
            historyError: false,
          });
        },
        () => {
          if (!isStale()) apply({ historyError: true });
        },
      );
    };

    /** Gives up the connection for a final state. */
    const end = (status: RoomStatus) => {
      finished = true;
      tracker.close(true);
      connection.disconnect();
      apply({ status });
    };

    const leave = () => {
      if (finished) return;
      finished = true;
      if (stateRef.current.status === 'live') connection.send({ type: 'leave' });
      tracker.close(true);
      connection.disconnect();
    };

    const handleEvent = (event: RoomEvent) => {
      if (finished) return;
      const current = stateRef.current;

      switch (event.type) {
        case 'snapshot': {
          const { room, members, queue, playback, joinRequests } = event.state;
          applyPlayback(playback, {
            status: 'live',
            errorCode: null,
            room,
            members,
            queue,
            joinRequests: room.hostId === userIdRef.current ? joinRequests : [],
          });
          if (!hasBeenLive) {
            hasBeenLive = true;
            clearPlayerRef.current();
          }
          loadHistory();
          return;
        }
        case 'play_state':
          if (current.status === 'live') applyPlayback(event.playback);
          return;
        case 'message':
        case 'message_updated':
          receivedLive.add(event.message.id);
          apply({ messages: mergeMessages(current.messages, [event.message]) });
          return;
        case 'queue_updated':
          apply({ queue: event.queue });
          return;
        case 'member_joined':
          if (current.members.some((m) => m.user.id === event.member.user.id)) return;
          apply({
            members: [...current.members, event.member],
            room: current.room && {
              ...current.room,
              listenerCount: current.room.listenerCount + 1,
            },
          });
          return;
        case 'member_left':
          if (!current.members.some((m) => m.user.id === event.userId)) return;
          apply({
            members: current.members.filter((m) => m.user.id !== event.userId),
            room: current.room && {
              ...current.room,
              listenerCount: Math.max(0, current.room.listenerCount - 1),
            },
          });
          return;
        case 'host_changed':
          apply({
            room: current.room && {
              ...current.room,
              hostId: event.hostId,
              hostName: event.hostName,
            },
            joinRequests: event.hostId === userIdRef.current ? current.joinRequests : [],
          });
          return;
        case 'join_requested':
          if (current.joinRequests.some((r) => r.id === event.request.id)) return;
          apply({ joinRequests: [...current.joinRequests, event.request] });
          return;
        case 'join_request_removed':
          apply({
            joinRequests: current.joinRequests.filter((r) => r.id !== event.requestId),
          });
          return;
        case 'join_approved':
          if (current.status === 'pending_approval') apply({ status: 'connecting' });
          return;
        case 'join_pending':
          apply({ status: 'pending_approval' });
          return;
        case 'join_failed':
          apply({ errorCode: event.code });
          end('error');
          return;
        case 'join_declined':
          end('declined');
          return;
        case 'kicked':
          end('kicked');
          return;
        case 'banned':
          end('banned');
          return;
        case 'room_ended':
          end('ended');
          return;
        case 'error':
          apply({ commandError: event.code });
      }
    };

    // Coming back is signalled by a new snapshot, so only drops matter here.
    const handleStatus = (status: ConnectionStatus) => {
      if (finished || status !== 'reconnecting' || stateRef.current.status !== 'live') return;
      droppedAt = positionOf(stateRef.current.playback, offsetMs);
      apply({ status: 'reconnecting' });
      syncListen();
    };

    const offEvent = connection.onEvent(handleEvent);
    const offStatus = connection.onStatus(handleStatus);
    sessionRef.current = { isOpen: () => !finished, leave };

    const ticker = setInterval(() => {
      const { status, playback } = stateRef.current;
      if (!finished && status === 'live' && playback?.isPlaying) {
        setPositionMs(positionOf(playback, offsetMs));
      }
    }, TICK_MS);

    roomService.join(roomId, inviteToken).then(
      (result) => {
        if (finished) return;
        if (result.status === 'pending') apply({ status: 'pending_approval' });
        if (inviteToken) connection.connect(roomId, inviteToken);
        else connection.connect(roomId);
      },
      (error: unknown) => {
        if (finished) return;
        const code = error instanceof RoomError ? error.code : null;
        if (code === 'room_banned') {
          end('banned');
          return;
        }
        apply({
          status: 'error',
          errorCode:
            code === 'room_private' || code === 'room_not_found' || code === 'room_full'
              ? code
              : 'network',
        });
      },
    );

    return () => {
      leave();
      clearInterval(ticker);
      offEvent();
      offStatus();
    };
  }, [roomId, inviteToken, attempt, connection, apply, features]);

  const actions = useMemo(() => {
    const isLive = () => !!sessionRef.current?.isOpen() && stateRef.current.status === 'live';
    const isHostNow = () => stateRef.current.room?.hostId === userIdRef.current;

    /** Runs `task` only for the host of a live room. */
    const asHost = (task: () => void) => {
      if (isLive() && isHostNow()) task();
    };

    const validText = (text: string) => {
      const trimmed = text.trim();
      return trimmed.length > 0 && trimmed.length <= MESSAGE_MAX ? trimmed : null;
    };

    const removeUser = (type: 'kick' | 'ban', target: string) =>
      asHost(() => {
        if (target !== userIdRef.current) connection.send({ type, userId: target });
      });

    return {
      /** Returns whether the message was sent. */
      sendChat(text: string): boolean {
        const valid = validText(text);
        if (!isLive() || !valid) return false;
        connection.send({ type: 'chat', text: valid });
        return true;
      },
      whisper(toUserId: string, text: string): boolean {
        const valid = validText(text);
        if (!isLive() || !valid || toUserId === userIdRef.current) return false;
        connection.send({ type: 'whisper', toUserId, text: valid });
        return true;
      },
      requestSong(songId: string) {
        if (isLive() && !isHostNow()) connection.send({ type: 'request_song', songId });
      },
      resolveRequest(messageId: string, approve: boolean) {
        asHost(() => connection.send({ type: 'resolve_request', messageId, approve }));
      },
      addSong(songId: string) {
        asHost(() => connection.send({ type: 'add_song', songId }));
      },
      playPause() {
        asHost(() =>
          connection.send({ type: stateRef.current.playback?.isPlaying ? 'pause' : 'play' }),
        );
      },
      skip() {
        asHost(() => connection.send({ type: 'skip' }));
      },
      kick(target: string) {
        removeUser('kick', target);
      },
      ban(target: string) {
        removeUser('ban', target);
      },
      resolveJoin(requestId: string, approve: boolean) {
        asHost(() => connection.send({ type: 'resolve_join', requestId, approve }));
      },
      async getInviteLink(): Promise<string | null> {
        if (!isLive() || !isHostNow()) return null;
        return roomService.getInviteLink(roomId);
      },
      clearCommandError() {
        apply({ commandError: null });
      },
      leave() {
        sessionRef.current?.leave();
      },
      retry() {
        if (stateRef.current.status === 'error') setAttempt((n) => n + 1);
      },
    };
  }, [roomId, connection, apply]);

  return {
    ...state,
    features,
    positionMs,
    isHost: !!state.room && state.room.hostId === userId,
    ...actions,
  };
}