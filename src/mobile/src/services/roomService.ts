import type { Room, RoomMessage, RoomUser, RoomVisibility } from '@/types/models';
import { getMockSessionUser } from './authService';
import { listPublicRooms, rooms } from './musicService';

/** Limits for a room name, after trimming. */
export const ROOM_NAME_MIN = 3;
export const ROOM_NAME_MAX = 40;

export type RoomErrorCode =
  | 'room_private'
  | 'room_banned'
  | 'room_not_found'
  | 'not_host'
  | 'invalid_name'
  | 'room_full'
  | 'slow_down'
  | 'queue_empty'
  | 'already_requested'
  | 'song_unavailable'
  | 'media_unavailable'
  | 'unsupported'
  | 'failed';

export class RoomError extends Error {
  constructor(public code: RoomErrorCode, message: string) {
    super(message);
    this.name = 'RoomError';
  }
}

export interface CreateRoomInput {
  name: string;
  visibility: RoomVisibility;
  /** Only meaningful for private rooms. */
  autoApprove: boolean;
}

export type JoinResult = { status: 'joined' } | { status: 'pending'; requestId: string };

/** Contract the real REST implementation (WBS-14.3) must satisfy. */
export interface RoomService {
  /** Public rooms only, busiest first. */
  listRooms(): Promise<Room[]>;
  createRoom(input: CreateRoomInput): Promise<Room>;
  /** A private room needs a valid invite token unless the caller is its host. */
  getRoom(roomId: string, inviteToken?: string): Promise<Room>;
  join(roomId: string, inviteToken?: string): Promise<JoinResult>;
  /** The last 50 messages, oldest first. */
  getMessages(roomId: string): Promise<RoomMessage[]>;
  /** Host only. */
  getInviteLink(roomId: string): Promise<string>;
}

// ---------- Mock implementation ----------

const HISTORY_LIMIT = 50;

const delay = (ms = 400) => new Promise<void>((r) => setTimeout(r, ms));

const currentUser = () => getMockSessionUser() ?? { id: 'user-1', displayName: 'You' };

const inviteTokens = new Map<string, string>([
  ['r4', 'demo-invite-r4'],
  ['r5', 'demo-invite-r5'],
]);

const randomPart = () => Math.random().toString(36).slice(2, 10);

const chatter: RoomUser[] = [
  { id: 'u9', displayName: 'melis', avatarUrl: null },
  { id: 'u7', displayName: 'caner', avatarUrl: null },
  { id: 'u3', displayName: 'Ada', avatarUrl: null },
];

const LINES = ['Great pick!', 'This one is so good', 'Hello everyone', 'Turn it up'];

const HISTORY_SIZE = 60;
const historyStart = Date.now() - HISTORY_SIZE * 30_000;

const history: Record<string, RoomMessage[]> = {
  r1: Array.from({ length: HISTORY_SIZE }, (_, i): RoomMessage => ({
    id: `m${i + 1}`,
    kind: 'chat',
    author: chatter[i % chatter.length],
    text: LINES[i % LINES.length],
    sentAt: new Date(historyStart + i * 30_000).toISOString(),
  })),
};

let nextRoomNumber = 1;

function findRoom(roomId: string): Room {
  const room = rooms.find((r) => r.id === roomId);
  if (!room) throw new RoomError('room_not_found', 'This room no longer exists.');
  return room;
}

function findAccessibleRoom(roomId: string, inviteToken?: string): Room {
  const room = findRoom(roomId);
  if (room.visibility === 'public' || room.hostId === currentUser().id) return room;
  if (inviteToken && inviteToken === inviteTokens.get(room.id)) return room;
  throw new RoomError('room_private', 'You need an invite link to join this room.');
}

export const mockRoomService: RoomService = {
  async listRooms() {
    await delay();
    return listPublicRooms();
  },

  async createRoom({ name, visibility, autoApprove }) {
    await delay();
    const trimmed = name.trim();
    if (trimmed.length < ROOM_NAME_MIN || trimmed.length > ROOM_NAME_MAX) {
      throw new RoomError(
        'invalid_name',
        `Room names must be ${ROOM_NAME_MIN} to ${ROOM_NAME_MAX} characters.`,
      );
    }
    const user = currentUser();
    const id = `room-${nextRoomNumber++}`;
    const room: Room = {
      id,
      name: trimmed,
      hostId: user.id,
      hostName: user.displayName,
      visibility,
      autoApprove: visibility === 'public' ? true : autoApprove,
      listenerCount: 1,
      currentSong: null,
      createdAt: new Date().toISOString(),
    };
    if (visibility === 'private') inviteTokens.set(id, randomPart() + randomPart());
    rooms.push(room);
    return { ...room };
  },

  async getRoom(roomId, inviteToken) {
    await delay();
    return { ...findAccessibleRoom(roomId, inviteToken) };
  },

  async join(roomId, inviteToken) {
    await delay();
    const room = findAccessibleRoom(roomId, inviteToken);
    const needsApproval =
      room.visibility === 'private' && !room.autoApprove && room.hostId !== currentUser().id;
    return needsApproval
      ? { status: 'pending', requestId: `join-${randomPart()}` }
      : { status: 'joined' };
  },

  async getMessages(roomId) {
    await delay();
    findRoom(roomId);
    return (history[roomId] ?? []).slice(-HISTORY_LIMIT);
  },

  async getInviteLink(roomId) {
    await delay(200);
    const room = findRoom(roomId);
    if (room.hostId !== currentUser().id) {
      throw new RoomError('not_host', 'Only the host can share the invite link.');
    }
    const link = `interlude://room/${room.id}`;
    const token = inviteTokens.get(room.id);
    return token ? `${link}?invite=${token}` : link;
  },
};