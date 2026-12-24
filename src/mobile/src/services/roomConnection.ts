import type {
  JoinRequest,
  Room,
  RoomMember,
  RoomMessage,
  RoomPlayback,
  RoomState,
  RoomUser,
  Song,
} from '@/types/models';
import { getMockSessionUser } from './authService';
import { rooms, songs } from './musicService';
import type { RoomErrorCode } from './roomService';

export type RoomCommand =
  | { type: 'chat'; text: string }
  | { type: 'whisper'; toUserId: string; text: string }
  | { type: 'request_song'; songId: string }
  | { type: 'resolve_request'; messageId: string; approve: boolean }
  | { type: 'add_song'; songId: string }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'skip' }
  | { type: 'kick'; userId: string }
  | { type: 'ban'; userId: string }
  | { type: 'resolve_join'; requestId: string; approve: boolean }
  | { type: 'leave' };

export type RoomEvent =
  | { type: 'snapshot'; state: RoomState }
  | { type: 'message'; message: RoomMessage }
  | { type: 'message_updated'; message: RoomMessage }
  | { type: 'play_state'; playback: RoomPlayback }
  | { type: 'queue_updated'; queue: Song[] }
  | { type: 'member_joined'; member: RoomMember }
  | { type: 'member_left'; userId: string }
  | { type: 'host_changed'; hostId: string; hostName: string }
  | { type: 'join_requested'; request: JoinRequest }
  | { type: 'join_request_removed'; requestId: string }
  | { type: 'join_approved' }
  /** Getting back in needs the host's approval again. */
  | { type: 'join_pending' }
  /** The connection could not get into the room and has given up. */
  | { type: 'join_failed'; code: 'room_private' | 'room_full' | 'room_not_found' | 'network' }
  | { type: 'join_declined' }
  | { type: 'kicked'; reason?: string }
  | { type: 'banned'; reason?: string }
  | { type: 'room_ended' }
  | { type: 'error'; code: RoomErrorCode };

export type ConnectionStatus = 'connecting' | 'open' | 'reconnecting' | 'closed';

/** What a server can do in a room; screens hide the rest. */
export interface RoomFeatures {
  whisper: boolean;
  /** Kick and ban. */
  moderation: boolean;
  /** Whether the playback position is known, so there is a progress bar and listens count. */
  position: boolean;
}

export const ALL_ROOM_FEATURES: RoomFeatures = {
  whisper: true,
  moderation: true,
  position: true,
};

/** One live connection to one room. */
export interface RoomConnection {
  /** Everything when absent. */
  features?: RoomFeatures;
  /** The invite is kept, to get back into a private room after a long drop. */
  connect(roomId: string, inviteToken?: string): void;
  send(command: RoomCommand): void;
  onEvent(listener: (event: RoomEvent) => void): () => void;
  onStatus(listener: (status: ConnectionStatus) => void): () => void;
  disconnect(): void;
}

// ---------- Mock server ----------

const CONNECT_MS = 100;
const REPLY_MS = 100;
const APPROVAL_MS = 1500;
const DEMO_JOIN_MS = 3000;

const HOST_ONLY: RoomCommand['type'][] = [
  'resolve_request',
  'add_song',
  'play',
  'pause',
  'skip',
  'kick',
  'ban',
  'resolve_join',
];

const DEMO_LISTENER: RoomUser = { id: 'demo-listener', displayName: 'Deniz', avatarUrl: null };
const DEMO_GUEST: RoomUser = { id: 'demo-guest', displayName: 'Ece', avatarUrl: null };

/** Server-side state of a room. It outlives connections, so reconnecting keeps it. */
interface Session {
  roomId: string;
  members: RoomMember[];
  queue: Song[];
  song: Song | null;
  isPlaying: boolean;
  positionMs: number;
  updatedAt: number;
  messages: Map<string, RoomMessage>;
  joinRequests: JoinRequest[];
  banned: Set<string>;
  demoStarted: boolean;
}

const sessions = new Map<string, Session>();
let nextId = 1;

const currentUser = (): RoomUser => {
  const user = getMockSessionUser();
  return user
    ? { id: user.id, displayName: user.displayName, avatarUrl: user.avatarUrl }
    : { id: 'user-1', displayName: 'You', avatarUrl: null };
};

const findRoom = (roomId: string) => rooms.find((r) => r.id === roomId);

/** Replaces the room object, so screens holding the old one re-render. */
function updateRoom(roomId: string, patch: Partial<Room>) {
  const index = rooms.findIndex((r) => r.id === roomId);
  if (index >= 0) rooms[index] = { ...rooms[index], ...patch };
}

function getSession(room: Room): Session {
  const existing = sessions.get(room.id);
  if (existing) return existing;

  // The seeded host is already counted in listenerCount, and so is a new room's creator.
  const host: RoomUser = { id: room.hostId, displayName: room.hostName, avatarUrl: null };
  const session: Session = {
    roomId: room.id,
    members: [{ user: host, joinedAt: room.createdAt }],
    queue: [],
    song: room.currentSong,
    isPlaying: !!room.currentSong,
    positionMs: 0,
    updatedAt: Date.now(),
    messages: new Map(),
    joinRequests: [],
    banned: new Set(),
    demoStarted: false,
  };
  sessions.set(room.id, session);
  return session;
}

const isMember = (session: Session, userId: string) =>
  session.members.some((m) => m.user.id === userId);

function addMember(session: Session, user: RoomUser): RoomMember {
  const member = { user, joinedAt: new Date().toISOString() };
  session.members = [...session.members, member];
  updateRoom(session.roomId, {
    listenerCount: (findRoom(session.roomId)?.listenerCount ?? 0) + 1,
  });
  return member;
}

function removeMember(session: Session, userId: string): boolean {
  if (!isMember(session, userId)) return false;
  session.members = session.members.filter((m) => m.user.id !== userId);
  updateRoom(session.roomId, {
    listenerCount: Math.max(0, (findRoom(session.roomId)?.listenerCount ?? 1) - 1),
  });
  return true;
}

const positionOf = (session: Session) => {
  if (!session.isPlaying || !session.song) return session.positionMs;
  const elapsed = session.positionMs + Date.now() - session.updatedAt;
  return Math.min(Math.max(elapsed, 0), session.song.durationMs);
};

const playbackOf = (session: Session): RoomPlayback => ({
  song: session.song,
  isPlaying: session.isPlaying,
  positionMs: session.positionMs,
  updatedAt: new Date(session.updatedAt).toISOString(),
  serverTime: new Date().toISOString(),
});

function writePlayback(session: Session, song: Song | null, isPlaying: boolean, positionMs: number) {
  session.song = song;
  session.isPlaying = isPlaying;
  session.positionMs = positionMs;
  session.updatedAt = Date.now();
  updateRoom(session.roomId, { currentSong: song });
}

/** Moves past songs that ended while nobody was connected. */
function catchUp(session: Session) {
  while (session.isPlaying && session.song && positionOf(session) >= session.song.durationMs) {
    const next = session.queue.shift() ?? null;
    writePlayback(session, next, !!next, 0);
  }
}

export function createMockRoomConnection({
  demoActivity = false,
}: { demoActivity?: boolean } = {}): RoomConnection {
  const eventListeners = new Set<(event: RoomEvent) => void>();
  const statusListeners = new Set<(status: ConnectionStatus) => void>();
  const timers = new Set<ReturnType<typeof setTimeout>>();
  let songTimer: ReturnType<typeof setTimeout> | null = null;
  /** The room this connection has entered; null until the snapshot is sent. */
  let session: Session | null = null;

  const emit = (event: RoomEvent) => [...eventListeners].forEach((listener) => listener(event));
  const setStatus = (status: ConnectionStatus) =>
    [...statusListeners].forEach((listener) => listener(status));

  const later = (ms: number, task: () => void) => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      task();
    }, ms);
    timers.add(timer);
  };

  const stopSongTimer = () => {
    if (songTimer !== null) clearTimeout(songTimer);
    songTimer = null;
  };

  const stopTimers = () => {
    timers.forEach(clearTimeout);
    timers.clear();
    stopSongTimer();
  };

  // ----- playback -----

  const scheduleSongEnd = (room: Session) => {
    stopSongTimer();
    if (!room.isPlaying || !room.song) return;
    songTimer = setTimeout(() => advance(room), room.song.durationMs - positionOf(room));
  };

  const setPlayback = (room: Session, song: Song | null, isPlaying: boolean, positionMs: number) => {
    writePlayback(room, song, isPlaying, positionMs);
    emit({ type: 'play_state', playback: playbackOf(room) });
    scheduleSongEnd(room);
  };

  function advance(room: Session) {
    const next = room.queue.shift();
    if (!next) {
      setPlayback(room, null, false, 0);
      return;
    }
    setPlayback(room, next, true, 0);
    emit({ type: 'queue_updated', queue: [...room.queue] });
  }

  const addSong = (room: Session, song: Song) => {
    if (!room.song) {
      setPlayback(room, song, true, 0);
      return;
    }
    room.queue = [...room.queue, song];
    emit({ type: 'queue_updated', queue: [...room.queue] });
  };

  // ----- messages -----

  const postMessage = (
    room: Session,
    message: Omit<RoomMessage, 'id' | 'sentAt'>,
  ) => {
    const full: RoomMessage = {
      ...message,
      id: `msg-${nextId++}`,
      sentAt: new Date().toISOString(),
    };
    room.messages.set(full.id, full);
    emit({ type: 'message', message: full });
  };

  const requestSong = (room: Session, author: RoomUser, songId: string) => {
    const song = songs.find((s) => s.id === songId);
    if (!song) return;
    postMessage(room, {
      kind: 'request',
      author,
      text: `Requested ${song.title}`,
      song,
      requestStatus: 'pending',
    });
  };

  // ----- demo activity, so a single user can try the room screen -----

  const startDemo = (room: Session) => {
    const info = findRoom(room.roomId);
    if (!demoActivity || room.demoStarted || info?.hostId !== currentUser().id) return;
    room.demoStarted = true;
    const gated = info.visibility === 'private' && !info.autoApprove;

    later(DEMO_JOIN_MS, () => {
      emit({ type: 'member_joined', member: addMember(room, DEMO_LISTENER) });

      if (gated) {
        const request: JoinRequest = {
          id: `join-${nextId++}`,
          user: DEMO_GUEST,
          requestedAt: new Date().toISOString(),
        };
        room.joinRequests = [...room.joinRequests, request];
        emit({ type: 'join_requested', request });
      }

      later(500, () => {
        if (!isMember(room, DEMO_LISTENER.id)) return;
        postMessage(room, { kind: 'chat', author: DEMO_LISTENER, text: 'Hi! Great room.' });
      });
      later(1000, () => {
        if (!isMember(room, DEMO_LISTENER.id)) return;
        requestSong(room, DEMO_LISTENER, songs[2].id);
      });
    });
  };

  // ----- entering and leaving -----

  const enter = (room: Room) => {
    const next = getSession(room);
    const me = currentUser();
    if (!isMember(next, me.id)) addMember(next, me);
    catchUp(next);
    session = next;

    const info = findRoom(room.id) ?? room;
    emit({
      type: 'snapshot',
      state: {
        room: { ...info },
        members: [...next.members],
        queue: [...next.queue],
        playback: playbackOf(next),
        joinRequests: info.hostId === me.id ? [...next.joinRequests] : [],
      },
    });
    scheduleSongEnd(next);
    startDemo(next);
  };

  const leave = (room: Session) => {
    const me = currentUser();
    const wasHost = findRoom(room.roomId)?.hostId === me.id;
    removeMember(room, me.id);

    if (room.members.length === 0) {
      const index = rooms.findIndex((r) => r.id === room.roomId);
      if (index >= 0) rooms.splice(index, 1);
      sessions.delete(room.roomId);
      return;
    }
    if (wasHost) {
      const [oldest] = [...room.members].sort((a, b) => a.joinedAt.localeCompare(b.joinedAt));
      updateRoom(room.roomId, { hostId: oldest.user.id, hostName: oldest.user.displayName });
    }
  };

  // ----- commands -----

  const handle = (room: Session, command: Exclude<RoomCommand, { type: 'leave' }>) => {
    const me = currentUser();
    if (HOST_ONLY.includes(command.type) && findRoom(room.roomId)?.hostId !== me.id) {
      emit({ type: 'error', code: 'not_host' });
      return;
    }

    switch (command.type) {
      case 'chat':
        postMessage(room, { kind: 'chat', author: me, text: command.text });
        return;
      case 'whisper': {
        const to = room.members.find((m) => m.user.id === command.toUserId)?.user;
        if (to) postMessage(room, { kind: 'whisper', author: me, to, text: command.text });
        return;
      }
      case 'request_song':
        requestSong(room, me, command.songId);
        return;
      case 'resolve_request': {
        const message = room.messages.get(command.messageId);
        if (!message || message.requestStatus !== 'pending') return;
        const updated: RoomMessage = {
          ...message,
          requestStatus: command.approve ? 'queued' : 'rejected',
        };
        room.messages.set(updated.id, updated);
        emit({ type: 'message_updated', message: updated });
        if (command.approve && updated.song) addSong(room, updated.song);
        return;
      }
      case 'add_song': {
        const song = songs.find((s) => s.id === command.songId);
        if (song) addSong(room, song);
        return;
      }
      case 'play':
        if (room.song && !room.isPlaying) setPlayback(room, room.song, true, room.positionMs);
        return;
      case 'pause':
        if (room.isPlaying) setPlayback(room, room.song, false, positionOf(room));
        return;
      case 'skip':
        if (room.song) advance(room);
        return;
      case 'kick':
      case 'ban':
        if (command.userId === me.id || !removeMember(room, command.userId)) return;
        if (command.type === 'ban') room.banned.add(command.userId);
        emit({ type: 'member_left', userId: command.userId });
        return;
      case 'resolve_join': {
        const request = room.joinRequests.find((r) => r.id === command.requestId);
        if (!request) return;
        room.joinRequests = room.joinRequests.filter((r) => r.id !== request.id);
        emit({ type: 'join_request_removed', requestId: request.id });
        if (command.approve) {
          emit({ type: 'member_joined', member: addMember(room, request.user) });
        }
      }
    }
  };

  return {
    connect(roomId) {
      stopTimers();
      session = null;
      setStatus('connecting');

      later(CONNECT_MS, () => {
        setStatus('open');
        const room = findRoom(roomId);
        if (!room) {
          emit({ type: 'room_ended' });
          return;
        }
        const me = currentUser();
        if (sessions.get(roomId)?.banned.has(me.id)) {
          emit({ type: 'banned' });
          return;
        }
        const needsApproval =
          room.visibility === 'private' && !room.autoApprove && room.hostId !== me.id;
        if (!needsApproval) {
          enter(room);
          return;
        }
        later(APPROVAL_MS, () => {
          emit({ type: 'join_approved' });
          enter(room);
        });
      });
    },

    send(command) {
      const room = session;
      if (!room) return;
      // Handled at once, because the caller disconnects right after leaving.
      if (command.type === 'leave') {
        stopTimers();
        session = null;
        leave(room);
        return;
      }
      later(REPLY_MS, () => handle(room, command));
    },

    onEvent(listener) {
      eventListeners.add(listener);
      return () => {
        eventListeners.delete(listener);
      };
    },

    onStatus(listener) {
      statusListeners.add(listener);
      return () => {
        statusListeners.delete(listener);
      };
    },

    disconnect() {
      stopTimers();
      session = null;
      setStatus('closed');
    },
  };
}