import type {
  JoinRequest,
  RoomMember,
  RoomMessage,
  RoomPlayback,
  RoomState,
  RoomUser,
} from '@/types/models';
import { makeRoom, makeSong } from './fixtures';

const iso = '2026-01-01T00:00:00.000Z';

export const makeRoomUser = (o: Partial<RoomUser> = {}): RoomUser => ({
  id: 'u9',
  displayName: 'melis',
  avatarUrl: null,
  ...o,
});

export const makeMember = (
  user: Partial<RoomUser> = {},
  joinedAt: string = iso,
): RoomMember => ({ user: makeRoomUser(user), joinedAt });

/** Uses the current (fake) clock, so the position starts exactly at `positionMs`. */
export const makePlayback = (o: Partial<RoomPlayback> = {}): RoomPlayback => {
  const now = new Date().toISOString();
  return {
    song: makeSong(),
    isPlaying: true,
    positionMs: 0,
    updatedAt: now,
    serverTime: now,
    ...o,
  };
};

/** The signed-in test user is `u1`; by default `u9` hosts. */
export const makeRoomState = (o: Partial<RoomState> = {}): RoomState => ({
  room: makeRoom({ hostId: 'u9', hostName: 'melis', listenerCount: 2 }),
  members: [makeMember(), makeMember({ id: 'u1', displayName: 'Taha' })],
  queue: [],
  playback: makePlayback(),
  joinRequests: [],
  ...o,
});

export const makeHostState = (o: Partial<RoomState> = {}): RoomState =>
  makeRoomState({
    room: makeRoom({ hostId: 'u1', hostName: 'Taha', listenerCount: 2 }),
    ...o,
  });

export const makeMessage = (o: Partial<RoomMessage> = {}): RoomMessage => ({
  id: 'm1',
  kind: 'chat',
  author: makeRoomUser(),
  text: 'Great pick!',
  sentAt: '2026-11-28T11:00:00.000Z',
  ...o,
});

export const makeJoinRequest = (o: Partial<JoinRequest> = {}): JoinRequest => ({
  id: 'j1',
  user: makeRoomUser({ id: 'u5', displayName: 'Ece' }),
  requestedAt: iso,
  ...o,
});