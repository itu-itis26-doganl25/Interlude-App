import { mockAuthService } from '@/services/authService';
import { mockMusicService } from '@/services/musicService';
import { mockRoomService, ROOM_NAME_MAX, ROOM_NAME_MIN, RoomError } from '@/services/roomService';
import { settle } from '../helpers/timers';

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

const login = () =>
  settle(mockAuthService.login({ email: 'host@interlude.app', password: 'secret123' }));

const create = (visibility: 'public' | 'private', autoApprove = true, name = 'My Room') =>
  settle(mockRoomService.createRoom({ name, visibility, autoApprove }));

describe('mockRoomService.listRooms', () => {
  it('returns only public rooms', async () => {
    const rooms = await settle(mockRoomService.listRooms());
    expect(rooms.length).toBeGreaterThan(0);
    expect(rooms.every((r) => r.visibility === 'public')).toBe(true);
  });

  it('sorts rooms by listener count, descending', async () => {
    const rooms = await settle(mockRoomService.listRooms());
    const counts = rooms.map((r) => r.listenerCount);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
  });
});

describe('mockRoomService.createRoom', () => {
  beforeEach(login);

  it('creates a room hosted by the signed-in user', async () => {
    const room = await create('public', true, '  Sunday Jazz  ');
    expect(room).toMatchObject({
      name: 'Sunday Jazz',
      hostId: 'user-1',
      hostName: 'host',
      visibility: 'public',
      listenerCount: 1,
      currentSong: null,
    });
    expect(room.id).toEqual(expect.any(String));
    expect(room.createdAt).toEqual(expect.any(String));
  });

  it('gives every room a unique id', async () => {
    const a = await create('public');
    const b = await create('public');
    expect(a.id).not.toBe(b.id);
  });

  it('lists a new public room', async () => {
    const room = await create('public');
    const rooms = await settle(mockRoomService.listRooms());
    expect(rooms.map((r) => r.id)).toContain(room.id);
  });

  it('never lists a new private room', async () => {
    const room = await create('private', false);
    const rooms = await settle(mockRoomService.listRooms());
    expect(rooms.map((r) => r.id)).not.toContain(room.id);
    expect(room.autoApprove).toBe(false);
  });

  it('ignores auto-approve off for public rooms', async () => {
    const room = await create('public', false);
    expect(room.autoApprove).toBe(true);
  });

  it('rejects a blank name', async () => {
    await expect(create('public', true, '   ')).rejects.toMatchObject({ code: 'invalid_name' });
  });
  
  it.each(['ab', '  ab  ', 'a'.repeat(41)])('rejects the name "%s"', async (name) => {
    await expect(create('public', true, name)).rejects.toMatchObject({ code: 'invalid_name' });
  });

  it.each(['abc', 'a'.repeat(40), `  ${'b'.repeat(40)}  `])(
    'accepts the name "%s"',
    async (name) => {
      await expect(create('public', true, name)).resolves.toMatchObject({ name: name.trim() });
    },
  );
});

describe('mockRoomService.getRoom', () => {
  it('returns a public room without a token', async () => {
    const room = await settle(mockRoomService.getRoom('r1'));
    expect(room.name).toBe('Late Night Lo-Fi');
  });

  it('rejects an unknown room with a RoomError', async () => {
    const error = await settle(mockRoomService.getRoom('nope')).catch((e) => e);
    expect(error).toBeInstanceOf(RoomError);
    expect(error.code).toBe('room_not_found');
  });

  it('rejects a private room without a token', async () => {
    await expect(settle(mockRoomService.getRoom('r4'))).rejects.toMatchObject({
      code: 'room_private',
    });
  });

  it('rejects a private room with a wrong token', async () => {
    await expect(settle(mockRoomService.getRoom('r4', 'wrong'))).rejects.toMatchObject({
      code: 'room_private',
    });
  });

  it('returns a private room with a valid token', async () => {
    const room = await settle(mockRoomService.getRoom('r4', 'demo-invite-r4'));
    expect(room.visibility).toBe('private');
  });

  it('lets the host open their own private room without a token', async () => {
    await login();
    const created = await create('private');
    const room = await settle(mockRoomService.getRoom(created.id));
    expect(room.id).toBe(created.id);
  });
});

describe('mockRoomService.join', () => {
  it('joins a public room directly', async () => {
    await expect(settle(mockRoomService.join('r1'))).resolves.toEqual({ status: 'joined' });
  });

  it('joins a private auto-approve room with a valid token', async () => {
    await expect(settle(mockRoomService.join('r4', 'demo-invite-r4'))).resolves.toEqual({
      status: 'joined',
    });
  });

  it('returns pending when the host has to approve', async () => {
    await expect(settle(mockRoomService.join('r5', 'demo-invite-r5'))).resolves.toEqual({
      status: 'pending',
      requestId: expect.any(String),
    });
  });

  it('rejects a private room without a valid token', async () => {
    await expect(settle(mockRoomService.join('r5'))).rejects.toMatchObject({
      code: 'room_private',
    });
  });

  it('rejects an unknown room', async () => {
    await expect(settle(mockRoomService.join('nope'))).rejects.toMatchObject({
      code: 'room_not_found',
    });
  });
});

describe('mockRoomService.getMessages', () => {
  it('returns only the last 50 messages, oldest first', async () => {
    const messages = await settle(mockRoomService.getMessages('r1'));
    expect(messages).toHaveLength(50);
    expect(messages[0].id).toBe('m11');
    expect(messages[49].id).toBe('m60');
    const times = messages.map((m) => m.sentAt);
    expect(times).toEqual([...times].sort());
  });

  it('returns an empty list for a room without messages', async () => {
    await expect(settle(mockRoomService.getMessages('r2'))).resolves.toEqual([]);
  });

  it('rejects an unknown room', async () => {
    await expect(settle(mockRoomService.getMessages('nope'))).rejects.toMatchObject({
      code: 'room_not_found',
    });
  });
});

describe('mockRoomService.getInviteLink', () => {
  beforeEach(login);

  it('returns a link without a token for the host of a public room', async () => {
    const room = await create('public');
    await expect(settle(mockRoomService.getInviteLink(room.id))).resolves.toBe(
      `interlude://room/${room.id}`,
    );
  });

  it('returns a link with a token for the host of a private room', async () => {
    const room = await create('private');
    const link = await settle(mockRoomService.getInviteLink(room.id));
    expect(link.startsWith(`interlude://room/${room.id}?invite=`)).toBe(true);
    expect(link.split('invite=')[1].length).toBeGreaterThan(0);
  });

  it('keeps the same link on every call', async () => {
    const room = await create('private');
    const first = await settle(mockRoomService.getInviteLink(room.id));
    const second = await settle(mockRoomService.getInviteLink(room.id));
    expect(second).toBe(first);
  });

  it('refuses anyone who is not the host', async () => {
    await expect(settle(mockRoomService.getInviteLink('r1'))).rejects.toMatchObject({
      code: 'not_host',
    });
  });

  it('rejects an unknown room', async () => {
    await expect(settle(mockRoomService.getInviteLink('nope'))).rejects.toMatchObject({
      code: 'room_not_found',
    });
  });
});

describe('private rooms in discovery', () => {
  it('are left out of the browse feed, which is sorted by listeners', async () => {
    const { liveRooms } = await settle(mockMusicService.getBrowseFeed());
    expect(liveRooms.every((r) => r.visibility === 'public')).toBe(true);
    const counts = liveRooms.map((r) => r.listenerCount);
    expect(counts).toEqual([...counts].sort((a, b) => b - a));
  });

  it('are left out of search results', async () => {
    await login();
    await create('private', true, 'Hidden Gem Session');
    const results = await settle(mockMusicService.search('hidden gem'));
    expect(results.rooms).toEqual([]);
  });

  it('shows a newly created public room in search results', async () => {
    await login();
    const room = await create('public', true, 'Open Mic Corner');
    const results = await settle(mockMusicService.search('open mic'));
    expect(results.rooms.map((r) => r.id)).toEqual([room.id]);
  });
});

describe('room name limits', () => {
  it('are exported for the form', () => {
    expect(ROOM_NAME_MIN).toBe(3);
    expect(ROOM_NAME_MAX).toBe(40);
  });
});