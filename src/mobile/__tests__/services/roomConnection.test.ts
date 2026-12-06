import { songs } from '@/services/musicService';
import {
  createMockRoomConnection,
  type ConnectionStatus,
  type RoomCommand,
  type RoomConnection,
  type RoomEvent,
} from '@/services/roomConnection';
import { mockRoomService } from '@/services/roomService';
import { settle } from '../helpers/timers';

let connections: RoomConnection[] = [];

beforeEach(() => jest.useFakeTimers());
afterEach(() => {
  connections.forEach((c) => c.disconnect());
  connections = [];
  jest.useRealTimers();
});

const advance = (ms: number) => jest.advanceTimersByTimeAsync(ms);

async function open(roomId: string, options?: { demoActivity?: boolean }) {
  const connection = createMockRoomConnection(options);
  connections.push(connection);
  const events: RoomEvent[] = [];
  const statuses: ConnectionStatus[] = [];
  connection.onEvent((e) => events.push(e));
  connection.onStatus((s) => statuses.push(s));
  connection.connect(roomId);
  await advance(2000);
  return { connection, events, statuses };
}

const ofType = <T extends RoomEvent['type']>(events: RoomEvent[], type: T) =>
  events.filter((e): e is Extract<RoomEvent, { type: T }> => e.type === type);

const lastOf = <T extends RoomEvent['type']>(events: RoomEvent[], type: T) => {
  const found = ofType(events, type);
  expect(found.length).toBeGreaterThan(0);
  return found[found.length - 1];
};

async function send(connection: RoomConnection, command: RoomCommand) {
  connection.send(command);
  await advance(200);
}

/** The signed-in user (the mock falls back to `user-1`) hosts this room. */
async function openOwnRoom(
  options?: { demoActivity?: boolean },
  visibility: 'public' | 'private' = 'public',
  autoApprove = true,
) {
  const room = await settle(
    mockRoomService.createRoom({ name: 'Own Room', visibility, autoApprove }),
  );
  return { room, ...(await open(room.id, options)) };
}

describe('mock room connection: connecting', () => {
  it('reports its status and sends a snapshot that includes the user', async () => {
    const { events, statuses } = await open('r2');
    expect(statuses).toEqual(['connecting', 'open']);
    const { state } = lastOf(events, 'snapshot');
    expect(state.room.id).toBe('r2');
    expect(state.members.map((m) => m.user.id)).toEqual(
      expect.arrayContaining(['user-1', state.room.hostId]),
    );
    expect(state).not.toHaveProperty('messages');
    expect(state.playback).toMatchObject({ isPlaying: true, serverTime: expect.any(String) });
    expect(state.playback.song?.id).toBe('s2');
    expect(state.joinRequests).toEqual([]);
  });

  it('approves a pending user before sending the snapshot', async () => {
    const { events } = await open('r5');
    expect(events.map((e) => e.type).slice(0, 2)).toEqual(['join_approved', 'snapshot']);
  });

  it('skips the approval step for auto-approve rooms', async () => {
    const { events } = await open('r4');
    expect(ofType(events, 'join_approved')).toHaveLength(0);
    expect(events[0].type).toBe('snapshot');
  });

  it('reports an unknown room as ended', async () => {
    const { events } = await open('nope');
    expect(events.map((e) => e.type)).toEqual(['room_ended']);
  });

  it('stays silent after disconnecting', async () => {
    const { connection, events, statuses } = await open('r2');
    connection.disconnect();
    const count = events.length;
    await send(connection, { type: 'chat', text: 'hello?' });
    await advance(600_000);
    expect(events).toHaveLength(count);
    expect(statuses[statuses.length - 1]).toBe('closed');
  });

  it('stops calling a listener after it unsubscribes', async () => {
    const { connection } = await open('r2');
    const listener = jest.fn();
    const unsubscribe = connection.onEvent(listener);
    unsubscribe();
    await send(connection, { type: 'chat', text: 'hi' });
    expect(listener).not.toHaveBeenCalled();
  });
});

describe('mock room connection: messages', () => {
  it('echoes a chat message with a unique id', async () => {
    const { connection, events } = await open('r2');
    await send(connection, { type: 'chat', text: 'one' });
    await send(connection, { type: 'chat', text: 'two' });
    const [first, second] = ofType(events, 'message').map((e) => e.message);
    expect(first).toMatchObject({ kind: 'chat', text: 'one', sentAt: expect.any(String) });
    expect(first.author?.id).toBe('user-1');
    expect(second.id).not.toBe(first.id);
  });

  it('echoes a whisper with its recipient', async () => {
    const { connection, events } = await open('r2');
    const { hostId } = lastOf(events, 'snapshot').state.room;
    await send(connection, { type: 'whisper', toUserId: hostId, text: 'psst' });
    const { message } = lastOf(events, 'message');
    expect(message).toMatchObject({ kind: 'whisper', text: 'psst' });
    expect(message.to?.id).toBe(hostId);
  });

  it('turns a song request into a pending request message', async () => {
    const { connection, events } = await open('r2');
    await send(connection, { type: 'request_song', songId: 's3' });
    const { message } = lastOf(events, 'message');
    expect(message).toMatchObject({ kind: 'request', requestStatus: 'pending' });
    expect(message.song?.id).toBe('s3');
  });

  it.each<RoomCommand>([
    { type: 'play' },
    { type: 'pause' },
    { type: 'skip' },
    { type: 'add_song', songId: 's1' },
    { type: 'kick', userId: 'u9' },
    { type: 'ban', userId: 'u9' },
  ])('refuses "$type" from someone who is not the host', async (command) => {
    const { connection, events } = await open('r2');
    const count = events.length;
    await send(connection, command);
    expect(events.slice(count)).toEqual([{ type: 'error', code: 'not_host' }]);
  });
});

describe('mock room connection: playback', () => {
  it('starts an empty room silent', async () => {
    const { events } = await openOwnRoom();
    const { state } = lastOf(events, 'snapshot');
    expect(state.room.hostId).toBe('user-1');
    expect(state.queue).toEqual([]);
    expect(state.playback).toMatchObject({ song: null, isPlaying: false });
  });

  it('plays the first added song right away and queues the next one', async () => {
    const { connection, events } = await openOwnRoom();
    await send(connection, { type: 'add_song', songId: 's1' });
    expect(lastOf(events, 'play_state').playback).toMatchObject({ isPlaying: true });
    expect(lastOf(events, 'play_state').playback.song?.id).toBe('s1');
    await send(connection, { type: 'add_song', songId: 's2' });
    expect(lastOf(events, 'queue_updated').queue.map((s) => s.id)).toEqual(['s2']);
  });

  it('pauses at the elapsed position and resumes', async () => {
    const { connection, events } = await openOwnRoom();
    await send(connection, { type: 'add_song', songId: 's1' });
    await advance(5000);
    await send(connection, { type: 'pause' });
    const paused = lastOf(events, 'play_state').playback;
    expect(paused.isPlaying).toBe(false);
    expect(paused.positionMs).toBeGreaterThanOrEqual(5000);
    expect(paused.positionMs).toBeLessThan(6000);
    await advance(20_000);
    await send(connection, { type: 'play' });
    const resumed = lastOf(events, 'play_state').playback;
    expect(resumed.isPlaying).toBe(true);
    expect(resumed.positionMs).toBe(paused.positionMs);
  });

  it('skips to the next song, then stops when the queue is empty', async () => {
    const { connection, events } = await openOwnRoom();
    await send(connection, { type: 'add_song', songId: 's1' });
    await send(connection, { type: 'add_song', songId: 's2' });
    await send(connection, { type: 'skip' });
    expect(lastOf(events, 'play_state').playback.song?.id).toBe('s2');
    expect(lastOf(events, 'queue_updated').queue).toEqual([]);
    await send(connection, { type: 'skip' });
    expect(lastOf(events, 'play_state').playback).toMatchObject({ song: null, isPlaying: false });
  });

  it('moves on when a song ends', async () => {
    const { connection, events } = await openOwnRoom();
    await send(connection, { type: 'add_song', songId: 's1' });
    await send(connection, { type: 'add_song', songId: 's2' });
    await advance(songs[0].durationMs + 500);
    expect(lastOf(events, 'play_state').playback.song?.id).toBe('s2');
  });

  it('shows the current song in the room list', async () => {
    const { room, connection } = await openOwnRoom();
    await send(connection, { type: 'add_song', songId: 's3' });
    const listed = await settle(mockRoomService.getRoom(room.id));
    expect(listed.currentSong?.id).toBe('s3');
  });
});

describe('mock room connection: leaving', () => {
  it('counts the user in while connected and out after leaving', async () => {
    const before = (await settle(mockRoomService.getRoom('r3'))).listenerCount;
    const { connection } = await open('r3');
    expect((await settle(mockRoomService.getRoom('r3'))).listenerCount).toBe(before + 1);
    await send(connection, { type: 'leave' });
    expect((await settle(mockRoomService.getRoom('r3'))).listenerCount).toBe(before);
  });

  it('removes a room when its last member leaves', async () => {
    const { room, connection } = await openOwnRoom();
    await send(connection, { type: 'leave' });
    await expect(settle(mockRoomService.getRoom(room.id))).rejects.toMatchObject({
      code: 'room_not_found',
    });
  });

  it('hands the room to the oldest remaining member', async () => {
    const { room, connection, events } = await openOwnRoom({ demoActivity: true });
    await advance(6000);
    const guest = lastOf(events, 'member_joined').member.user;
    await send(connection, { type: 'leave' });
    const updated = await settle(mockRoomService.getRoom(room.id));
    expect(updated.hostId).toBe(guest.id);
    expect(updated.hostName).toBe(guest.displayName);
  });
});

describe('mock room connection: demo activity', () => {
  const demoRoom = async (visibility: 'public' | 'private' = 'public', autoApprove = true) => {
    const result = await openOwnRoom({ demoActivity: true }, visibility, autoApprove);
    await advance(6000);
    return result;
  };

  it('is off by default', async () => {
    const { events } = await openOwnRoom();
    await advance(60_000);
    expect(events.map((e) => e.type)).toEqual(['snapshot']);
  });

  it('brings a listener who chats and requests a song', async () => {
    const { events } = await demoRoom();
    const guest = lastOf(events, 'member_joined').member.user;
    const messages = ofType(events, 'message').map((e) => e.message);
    expect(messages.map((m) => m.kind)).toEqual(['chat', 'request']);
    expect(messages.every((m) => m.author?.id === guest.id)).toBe(true);
    expect(messages[1].requestStatus).toBe('pending');
  });

  it('does nothing in rooms hosted by someone else', async () => {
    const { events } = await open('r2', { demoActivity: true });
    await advance(6000);
    expect(events.map((e) => e.type)).toEqual(['snapshot']);
  });

  it('adds the song when the host approves a request', async () => {
    const { connection, events } = await demoRoom();
    const request = lastOf(events, 'message').message;
    await send(connection, { type: 'resolve_request', messageId: request.id, approve: true });
    expect(lastOf(events, 'message_updated').message).toMatchObject({
      id: request.id,
      requestStatus: 'queued',
    });
    // The room was empty, so the song starts at once.
    expect(lastOf(events, 'play_state').playback.song?.id).toBe(request.song?.id);
  });

  it('marks a rejected request without queueing it', async () => {
    const { connection, events } = await demoRoom();
    const request = lastOf(events, 'message').message;
    await send(connection, { type: 'resolve_request', messageId: request.id, approve: false });
    expect(lastOf(events, 'message_updated').message.requestStatus).toBe('rejected');
    expect(ofType(events, 'play_state')).toHaveLength(0);
    expect(ofType(events, 'queue_updated')).toHaveLength(0);
  });

  it.each(['kick', 'ban'] as const)('removes a member on %s', async (type) => {
    const { connection, events } = await demoRoom();
    const guest = lastOf(events, 'member_joined').member.user;
    await send(connection, { type, userId: guest.id });
    expect(lastOf(events, 'member_left').userId).toBe(guest.id);
  });

  it('never lets the host remove themselves', async () => {
    const { connection, events } = await demoRoom();
    const count = events.length;
    await send(connection, { type: 'kick', userId: 'user-1' });
    await send(connection, { type: 'ban', userId: 'user-1' });
    expect(ofType(events.slice(count), 'member_left')).toHaveLength(0);
  });

  it('sends a join request only to approval-based private rooms', async () => {
    const open_ = await demoRoom('private', true);
    expect(ofType(open_.events, 'join_requested')).toHaveLength(0);
    const gated = await demoRoom('private', false);
    expect(ofType(gated.events, 'join_requested')).toHaveLength(1);
  });

  it.each([true, false])('resolves a join request (approve: %s)', async (approve) => {
    const { connection, events } = await demoRoom('private', false);
    const { request } = lastOf(events, 'join_requested');
    const count = events.length;
    await send(connection, { type: 'resolve_join', requestId: request.id, approve });
    const after = events.slice(count);
    expect(lastOf(after, 'join_request_removed').requestId).toBe(request.id);
    expect(ofType(after, 'member_joined').map((e) => e.member.user.id)).toEqual(
      approve ? [request.user.id] : [],
    );
  });
});