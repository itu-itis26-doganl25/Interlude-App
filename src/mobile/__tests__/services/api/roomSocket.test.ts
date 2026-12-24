import { createSocketRoomConnection, type Socket } from '@/services/api/roomSocket';
import { ApiError } from '@/services/api/errors';
import type { RoomEvent } from '@/services/roomConnection';
import { makeSong } from '../../helpers/fixtures';

const user = (id: number) => ({ id, username: `u${id}` });
const snapshot = (patch: object = {}) => ({
  id: 4,
  name: 'Friday',
  host: user(1),
  participant_count: 1,
  current_song: null,
  is_private: false,
  auto_approve: true,
  invite_token: null,
  created_at: '2026-12-16T12:00:00Z',
  participants: [{ user: user(1), joined_at: '2026-12-16T12:00:00Z' }],
  playback: { song: null, playing: false },
  ...patch,
});
const chat = (patch: object) => ({
  id: 50,
  kind: 'chat',
  author: user(1),
  text: 'hi',
  song: null,
  request_status: null,
  created_at: '2026-12-16T12:00:01Z',
  ...patch,
});

function setup({ withAudio = false } = {}) {
  const sockets: (Socket & { url: string; sent: any[]; closed: boolean })[] = [];
  const http = {
    request: jest.fn(async () => undefined as never),
    accessToken: jest.fn(async (refused?: string) => (refused ? 'new' : 'old')),
    onSessionExpired: jest.fn(),
  };
  let hear: (state: any) => void = () => {};
  const audio = {
    connect: jest.fn((_: string, onState: typeof hear) => {
      hear = onState;
    }),
    disconnect: jest.fn(),
  };
  const connection = createSocketRoomConnection({
    audio: withAudio ? audio : undefined,
    baseUrl: 'https://api.test/',
    http,
    people: { card: async ({ username }) => ({ displayName: username, avatarUrl: null }) },
    getSongs: async (ids) => ids.map((id) => makeSong({ id, title: `Song ${id}` })),
    openSocket: (url) => {
      const socket = {
        url,
        sent: [] as any[],
        closed: false,
        onopen: null,
        onmessage: null,
        onclose: null,
        send(data: string) {
          this.sent.push(JSON.parse(data));
        },
        close() {
          this.closed = true;
        },
      };
      sockets.push(socket);
      return socket;
    },
  });
  const events: RoomEvent[] = [];
  const statuses: string[] = [];
  connection.onEvent((event) => events.push(event));
  connection.onStatus((status) => statuses.push(status));
  const flush = () => jest.advanceTimersByTimeAsync(0);
  const receive = async (type: string, payload: object = {}) => {
    sockets.at(-1)!.onmessage!({ data: JSON.stringify({ type, payload }) });
    await flush();
  };
  const connect = async (patch?: object) => {
    connection.connect('4');
    await flush();
    sockets.at(-1)!.onopen!();
    await receive('room.snapshot', snapshot(patch));
  };
  const close = async (code: number) => {
    sockets.at(-1)!.onclose!({ code });
    await flush();
  };
  const sent = () => sockets.at(-1)!.sent;
  const sound = (state: object) => hear(state);
  return { audio, sound, connection, http, sockets, events, statuses, connect, receive, close, sent, flush };
}

beforeEach(() => jest.useFakeTimers());
afterEach(() => jest.useRealTimers());

describe('room socket', () => {
  it('opens with the token and turns the snapshot into room state', async () => {
    const t = setup();
    await t.connect({ playback: { song: { id: 11, title: 'x' }, playing: true } });

    expect(t.sockets[0].url).toBe('wss://api.test/ws/rooms/4/?token=old');
    expect(t.statuses).toEqual(['connecting', 'open']);
    expect(t.events[0]).toMatchObject({
      type: 'snapshot',
      state: {
        room: { id: '4', hostId: '1' },
        members: [{ user: { id: '1', displayName: 'u1' } }],
        playback: { isPlaying: true, song: { id: '11', title: 'Song 11' } },
      },
    });
  });

  it('pings while open', async () => {
    const t = setup();
    await t.connect();
    await jest.advanceTimersByTimeAsync(25_000);
    expect(t.sent()).toContainEqual({ type: 'ping', payload: {} });
  });

  it('passes on messages and people coming and going', async () => {
    const t = setup();
    await t.connect();
    await t.receive('chat.message', { message: chat({}) });
    await t.receive('participant.joined', { user: user(2), joined_at: 'x' });
    await t.receive('participant.left', { user: user(2) });

    expect(t.events.map((e) => e.type)).toEqual([
      'snapshot',
      'message',
      'member_joined',
      'member_left',
    ]);
  });

  it('turns commands into server messages', async () => {
    const t = setup();
    await t.connect();
    t.connection.send({ type: 'chat', text: 'hi' });
    t.connection.send({ type: 'add_song', songId: '11' });
    t.connection.send({ type: 'resolve_join', requestId: '9', approve: false });
    t.connection.send({ type: 'whisper', toUserId: '2', text: 'psst' });
    t.connection.send({ type: 'kick', userId: '2' });
    t.connection.send({ type: 'ban', userId: '2' });

    expect(t.sent()).toEqual([
      { type: 'chat.send', payload: { text: 'hi' } },
      { type: 'playback.load', payload: { song_id: 11 } },
      { type: 'join_request.decline', payload: { request_id: 9 } },
      { type: 'chat.whisper', payload: { to: 2, text: 'psst' } },
      { type: 'participant.kick', payload: { user_id: 2 } },
      { type: 'participant.ban', payload: { user_id: 2 } },
    ]);
  });

  const loaded = {
    playback: { song: { id: 11, title: 'x' }, playing: true },
    pending_requests: [],
  };
  const finishSong = (t: ReturnType<typeof setup>) => {
    t.sound({ playing: true, positionMs: 199_500, durationMs: 200_000, songId: '11' });
    t.sound({ playing: false, positionMs: 0, durationMs: 200_000, songId: '11' });
  };

  it('starts a song added after the last one ended', async () => {
    const t = setup({ withAudio: true });
    await t.connect(loaded);
    finishSong(t);
    t.connection.send({ type: 'add_song', songId: '12' });

    expect(t.sent()).toEqual([{ type: 'playback.load', payload: { song_id: 12 } }]);
  });

  it('moves on when a song is queued after the last one ended', async () => {
    const t = setup({ withAudio: true });
    await t.connect(loaded);
    finishSong(t);
    await t.receive('queue.changed', { queue: [{ song: { id: 12, title: 'y' } }] });

    expect(t.sent()).toEqual([{ type: 'playback.next', payload: { after: 11 } }]);
  });

  it('joins a private room again with its invite', async () => {
    const t = setup();
    t.connection.connect('4', 'tok');
    await t.flush();
    t.sockets[0].onopen!();
    await t.receive('room.snapshot', snapshot());
    await t.close(1006);
    await jest.advanceTimersByTimeAsync(1000);
    await t.close(4403);

    expect(t.http.request).toHaveBeenCalledWith('rooms/4/join/', {
      method: 'POST',
      body: { invite: 'tok' },
    });
  });

  it.each([
    ['room_private', 404],
    ['room_full', 409],
  ])('says why it could not get back in (%s)', async (code, status) => {
    const t = setup();
    await t.connect();
    await t.close(1006);
    await jest.advanceTimersByTimeAsync(1000);
    t.http.request.mockRejectedValueOnce(new ApiError(status, code, code));
    await t.close(4403);

    expect(t.events.at(-1)).toEqual({ type: 'join_failed', code });
  });

  it('waits for the host again when rejoining needs approval', async () => {
    const t = setup();
    await t.connect();
    await t.close(1006);
    await jest.advanceTimersByTimeAsync(1000);
    t.http.request.mockResolvedValueOnce({ status: 'pending', request_id: 9 } as never);
    await t.close(4403);

    expect(t.events.at(-1)).toEqual({ type: 'join_pending' });
  });

  it('reports failure instead of staying silent without a session', async () => {
    const t = setup();
    t.http.accessToken.mockResolvedValue(null as never);
    t.connection.connect('4');
    await t.flush();

    expect(t.events).toEqual([{ type: 'join_failed', code: 'network' }]);
  });

  it('reports an id no room can have', () => {
    const t = setup();
    t.connection.connect('r1');
    expect(t.events).toEqual([{ type: 'join_failed', code: 'room_not_found' }]);
  });

  it('queues the song the host picks while another one is loaded', async () => {
    const t = setup();
    await t.connect({ playback: { song: { id: 11, title: 'x' }, playing: true } });
    t.connection.send({ type: 'add_song', songId: '12' });
    await t.receive('chat.message', {
      message: chat({ kind: 'request', song: { id: 12, title: 'y' }, request_status: 'pending' }),
    });

    expect(t.sent()).toEqual([
      { type: 'song_request.create', payload: { song_id: 12 } },
      { type: 'song_request.approve', payload: { request_id: 50 } },
    ]);
  });

  it('reconnects after a drop, waiting longer each time', async () => {
    const t = setup();
    await t.connect();
    await t.close(1006);
    expect(t.statuses.at(-1)).toBe('reconnecting');
    await jest.advanceTimersByTimeAsync(1000);
    expect(t.sockets).toHaveLength(2);
    await t.close(1006);
    await jest.advanceTimersByTimeAsync(1000);
    expect(t.sockets).toHaveLength(2);
    await jest.advanceTimersByTimeAsync(1000);
    expect(t.sockets).toHaveLength(3);
  });

  it('renews a refused token before reconnecting', async () => {
    const t = setup();
    await t.connect();
    await t.close(4401);
    expect(t.http.accessToken).toHaveBeenCalledWith('old');
    await jest.advanceTimersByTimeAsync(1000);
    expect(t.sockets).toHaveLength(2);
  });

  it('ends when the room is gone', async () => {
    const t = setup();
    await t.connect();
    await t.close(4404);
    expect(t.events.at(-1)).toEqual({ type: 'room_ended' });
    await jest.advanceTimersByTimeAsync(60_000);
    expect(t.sockets).toHaveLength(1);
  });

  it('joins again when it was away too long', async () => {
    const t = setup();
    await t.connect();
    await t.close(1006);
    await jest.advanceTimersByTimeAsync(1000);
    await t.close(4403);
    expect(t.http.request).toHaveBeenCalledWith('rooms/4/join/', { method: 'POST', body: {} });
    await jest.advanceTimersByTimeAsync(2000);
    expect(t.sockets).toHaveLength(3);
  });

  it('withdraws a join request it stops waiting for', async () => {
    const t = setup();
    t.connection.connect('4');
    await t.flush();
    t.sockets[0].onopen!();
    await t.receive('join_request.pending', { request_id: 9 });
    t.connection.disconnect();
    expect(t.http.request).toHaveBeenCalledWith('rooms/4/join/', { method: 'DELETE' });
    expect(t.sockets[0].closed).toBe(true);
  });

  it('leaves over REST when the socket is down', async () => {
    const t = setup();
    await t.connect();
    await t.close(1006);
    t.connection.send({ type: 'leave' });
    expect(t.http.request).toHaveBeenCalledWith('rooms/4/leave/', { method: 'POST' });
  });

  it('takes the position from the room audio', async () => {
    const t = setup({ withAudio: true });
    await t.connect({ playback: { song: { id: 11, title: 'x' }, playing: true } });
    t.sound({ playing: true, positionMs: 5000, durationMs: 200_000, songId: '11' });

    expect(t.connection.features?.position).toBe(true);
    expect(t.audio.connect).toHaveBeenCalledWith('4', expect.any(Function));
    expect(t.events.at(-1)).toMatchObject({
      type: 'play_state',
      playback: { positionMs: 5000, isPlaying: true },
    });
    t.connection.disconnect();
    expect(t.audio.disconnect).toHaveBeenCalled();
  });

  it('has the host move on when a song ends', async () => {
    const t = setup({ withAudio: true });
    await t.connect({
      playback: { song: { id: 11, title: 'x' }, playing: true },
      queue: [{ song: { id: 12, title: 'y' } }],
      pending_requests: [],
    });
    t.sound({ playing: true, positionMs: 199_500, durationMs: 200_000, songId: '11' });
    t.sound({ playing: false, positionMs: 0, durationMs: 200_000, songId: '11' });

    expect(t.sent()).toContainEqual({ type: 'playback.next', payload: { after: 11 } });
  });

  it('reads a whisper with its recipient', async () => {
    const t = setup();
    await t.connect();
    await t.receive('chat.message', { message: chat({ kind: 'whisper', recipient: user(2) }) });

    expect(t.events.at(-1)).toMatchObject({
      type: 'message',
      message: { kind: 'whisper', to: { id: '2', displayName: 'u2' } },
    });
  });

  it.each([
    [false, 'kicked'],
    [true, 'banned'],
  ])('tells a removed user (banned: %s)', async (banned, type) => {
    const t = setup();
    await t.connect();
    await t.receive('room.removed', { banned });
    expect(t.events.at(-1)).toEqual({ type });
  });

  it('leaves the chat line about a removal to the server', async () => {
    const t = setup();
    await t.connect();
    await t.receive('participant.left', { user: user(2), reason: 'kicked' });
    expect(t.events.map((e) => e.type)).toEqual(['snapshot', 'member_left']);
  });

  it('completes the song of a request', async () => {
    const t = setup();
    await t.connect();
    await t.receive('chat.message', {
      message: chat({ kind: 'request', song: { id: 12, title: 'y' }, request_status: 'pending' }),
    });

    expect(t.events.at(-1)).toMatchObject({
      message: { song: { id: '12', title: 'Song 12', artistName: makeSong().artistName } },
    });
  });

  it('is not audible until the room audio speaks, or after it drops', async () => {
    const t = setup({ withAudio: true });
    await t.connect({ playback: { song: { id: 11, title: 'x' }, playing: true } });
    expect(t.events[0]).toMatchObject({ state: { playback: { audible: false } } });

    t.sound({ playing: true, positionMs: 5000, durationMs: 200_000, songId: '11' });
    expect(t.events.at(-1)).toMatchObject({ playback: { audible: true, positionMs: 5000 } });

    t.sound(null as never);
    expect(t.events.at(-1)).toMatchObject({ playback: { audible: false, positionMs: 5000 } });
  });
});
