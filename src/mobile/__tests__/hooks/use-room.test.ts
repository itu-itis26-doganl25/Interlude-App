import { act, renderHook, waitFor } from '@testing-library/react-native';
import { useRoom } from '@/hooks/use-room';
import { useAuth } from '@/providers/AuthProvider';
import { listeningService, RoomError, roomService } from '@/services';
import type { RoomEvent } from '@/services/roomConnection';
import type { RoomMessage, RoomState } from '@/types/models';
import { mockUseAuth } from '../helpers/auth';
import { deferred } from '../helpers/deferred';
import { createFakeRoomConnection, type FakeRoomConnection } from '../helpers/fakeRoomConnection';
import { makeSong } from '../helpers/fixtures';
import { mockUsePlayer } from '../helpers/player';
import {
  makeHostState,
  makeJoinRequest,
  makeMember,
  makeMessage,
  makePlayback,
  makeRoomState,
} from '../helpers/roomFixtures';

jest.mock('@/providers/AuthProvider');
jest.mock('@/providers/PlayerProvider');
jest.mock('@/services', () => ({
  ...jest.requireActual('@/services'),
  roomService: { join: jest.fn(), getMessages: jest.fn(), getInviteLink: jest.fn() },
  listeningService: { report: jest.fn(), reportStart: jest.fn() },
  createRoomConnection: jest.fn(),
}));

const svc = roomService as jest.Mocked<typeof roomService>;
const listening = listeningService as jest.Mocked<typeof listeningService>;
const START = new Date('2026-11-28T12:00:00.000Z');
const SONG = makeSong(); // s1, 214 000 ms
const NEXT = makeSong({ id: 's2', title: 'Glass Horizon', durationMs: 187_000 });
let player: ReturnType<typeof mockUsePlayer>;

beforeEach(() => {
  jest.useFakeTimers();
  jest.setSystemTime(START);
  expect(useAuth).toBeDefined();
  mockUseAuth();
  player = mockUsePlayer();
  svc.join.mockReset().mockResolvedValue({ status: 'joined' });
  svc.getMessages.mockReset().mockResolvedValue([]);
  svc.getInviteLink.mockReset().mockResolvedValue('interlude://room/r1');
  listening.report.mockReset().mockResolvedValue(undefined);
  listening.reportStart.mockReset().mockResolvedValue(undefined);
});

afterEach(() => jest.useRealTimers());

// ----- helpers -----

async function mount(token?: string) {
  const connection = createFakeRoomConnection();
  const hook = await renderHook(() => useRoom('r1', token, { connection }));
  return { ...hook, connection };
}

const emit = (connection: FakeRoomConnection, event: RoomEvent) =>
  act(async () => {
    connection.emit(event);
  });

const setStatus = (connection: FakeRoomConnection, status: 'open' | 'reconnecting') =>
  act(async () => {
    connection.emitStatus(status);
  });

const wait = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

async function goLive(state: RoomState = makeRoomState()) {
  const hook = await mount();
  await waitFor(() => expect(hook.connection.connect).toHaveBeenCalledWith('r1'));
  await setStatus(hook.connection, 'open');
  await emit(hook.connection, { type: 'snapshot', state });
  return hook;
}

type Hook = Awaited<ReturnType<typeof goLive>>;

const run = (action: () => unknown) =>
  act(async () => {
    await action();
  });

const ids = (messages: RoomMessage[]) => messages.map((m) => m.id);
const memberIds = (hook: Hook) => hook.result.current.members.map((m) => m.user.id);

// ----- joining -----

describe('useRoom: joining', () => {
  it('joins over REST before opening the connection', async () => {
    const d = deferred<{ status: 'joined' }>();
    svc.join.mockReturnValue(d.promise);
    const { result, connection } = await mount('tok');
    expect(result.current.status).toBe('connecting');
    expect(svc.join).toHaveBeenCalledWith('r1', 'tok');
    expect(connection.connect).not.toHaveBeenCalled();
    await act(async () => {
      d.resolve({ status: 'joined' });
    });
    expect(connection.connect).toHaveBeenCalledWith('r1', 'tok');
    expect(result.current.status).toBe('connecting');
  });

  it('waits for approval again when the connection asks for it', async () => {
    const hook = await goLive();
    await emit(hook.connection, { type: 'join_pending' });
    expect(hook.result.current.status).toBe('pending_approval');
  });

  it('shows why the connection could not get in', async () => {
    const hook = await goLive();
    await emit(hook.connection, { type: 'join_failed', code: 'room_full' });
    expect(hook.result.current.status).toBe('error');
    expect(hook.result.current.errorCode).toBe('room_full');
  });

  it('goes live with the snapshot', async () => {
    const state = makeRoomState({ queue: [NEXT], joinRequests: [] });
    const { result } = await goLive(state);
    expect(result.current.status).toBe('live');
    expect(result.current.room).toEqual(state.room);
    expect(result.current.members).toEqual(state.members);
    expect(result.current.queue).toEqual([NEXT]);
    expect(result.current.playback).toEqual(state.playback);
    expect(result.current.joinRequests).toEqual([]);
    expect(result.current.isHost).toBe(false);
    expect(result.current.errorCode).toBeNull();
  });

  it.each(['room_private', 'room_not_found'] as const)('fails with %s', async (code) => {
    svc.join.mockRejectedValue(new RoomError(code, 'no'));
    const { result, connection } = await mount();
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.errorCode).toBe(code);
    expect(connection.connect).not.toHaveBeenCalled();
  });

  it('reports a ban from the join call', async () => {
    svc.join.mockRejectedValue(new RoomError('room_banned', 'no'));
    const { result, connection } = await mount();
    await waitFor(() => expect(result.current.status).toBe('banned'));
    expect(connection.connect).not.toHaveBeenCalled();
  });

  it('treats other failures as network errors and can retry', async () => {
    svc.join.mockRejectedValueOnce(new Error('offline'));
    const { result, connection } = await mount();
    await waitFor(() => expect(result.current.status).toBe('error'));
    expect(result.current.errorCode).toBe('network');
    await run(() => result.current.retry());
    await waitFor(() => expect(connection.connect).toHaveBeenCalledTimes(1));
    await emit(connection, { type: 'snapshot', state: makeRoomState() });
    expect(result.current.status).toBe('live');
    expect(result.current.errorCode).toBeNull();
    expect(svc.join).toHaveBeenCalledTimes(2);
  });

  it('waits for approval, then goes live', async () => {
    svc.join.mockResolvedValue({ status: 'pending', requestId: 'j1' });
    const { result, connection } = await mount('tok');
    await waitFor(() => expect(result.current.status).toBe('pending_approval'));
    expect(connection.connect).toHaveBeenCalledWith('r1', 'tok');
    await setStatus(connection, 'open');
    expect(result.current.status).toBe('pending_approval');
    await emit(connection, { type: 'join_approved' });
    expect(result.current.status).toBe('connecting');
    await emit(connection, { type: 'snapshot', state: makeRoomState() });
    expect(result.current.status).toBe('live');
  });

  it('closes the connection when the request is declined', async () => {
    svc.join.mockResolvedValue({ status: 'pending', requestId: 'j1' });
    const { result, connection } = await mount('tok');
    await waitFor(() => expect(result.current.status).toBe('pending_approval'));
    await emit(connection, { type: 'join_declined' });
    expect(result.current.status).toBe('declined');
    expect(connection.disconnect).toHaveBeenCalled();
  });

  it('does not connect when it is closed before the join answers', async () => {
    const d = deferred<{ status: 'joined' }>();
    svc.join.mockReturnValue(d.promise);
    const { unmount, connection } = await mount();
    await unmount();
    await act(async () => {
      d.resolve({ status: 'joined' });
    });
    expect(connection.connect).not.toHaveBeenCalled();
  });
});

// ----- history -----

describe('useRoom: message history', () => {
  const m1 = makeMessage({ id: 'm1', sentAt: '2026-11-28T11:00:01.000Z' });
  const m2 = makeMessage({ id: 'm2', sentAt: '2026-11-28T11:00:02.000Z' });
  const m3 = makeMessage({ id: 'm3', sentAt: '2026-11-28T11:00:03.000Z' });
  const m4 = makeMessage({ id: 'm4', sentAt: '2026-11-28T11:00:04.000Z' });

  it('loads the history after the snapshot', async () => {
    svc.getMessages.mockResolvedValue([m1, m2]);
    const hook = await mount();
    await waitFor(() => expect(hook.connection.connect).toHaveBeenCalled());
    expect(svc.getMessages).not.toHaveBeenCalled();
    await emit(hook.connection, { type: 'snapshot', state: makeRoomState() });
    expect(svc.getMessages).toHaveBeenCalledWith('r1');
    expect(ids(hook.result.current.messages)).toEqual(['m1', 'm2']);
    expect(hook.result.current.historyError).toBe(false);
  });

  it('merges live messages with the history by id, ordered by time', async () => {
    const d = deferred<RoomMessage[]>();
    svc.getMessages.mockReturnValue(d.promise);
    const hook = await mount();
    await waitFor(() => expect(hook.connection.connect).toHaveBeenCalled());
    await emit(hook.connection, { type: 'message', message: m3 });
    await emit(hook.connection, { type: 'snapshot', state: makeRoomState() });
    await emit(hook.connection, { type: 'message', message: m4 });
    await act(async () => {
      d.resolve([m1, m2, m3]);
    });
    expect(ids(hook.result.current.messages)).toEqual(['m1', 'm2', 'm3', 'm4']);
  });

  it('stays live with live messages when the history fails', async () => {
    svc.getMessages.mockRejectedValue(new Error('x'));
    const hook = await goLive();
    await emit(hook.connection, { type: 'message', message: m1 });
    expect(hook.result.current.status).toBe('live');
    expect(hook.result.current.historyError).toBe(true);
    expect(ids(hook.result.current.messages)).toEqual(['m1']);
  });

  it('replaces an updated message', async () => {
    const pending = makeMessage({ id: 'm1', kind: 'request', requestStatus: 'pending' });
    svc.getMessages.mockResolvedValue([pending]);
    const hook = await goLive();
    await emit(hook.connection, {
      type: 'message_updated',
      message: { ...pending, requestStatus: 'queued' },
    });
    expect(hook.result.current.messages).toHaveLength(1);
    expect(hook.result.current.messages[0].requestStatus).toBe('queued');
  });
});

// ----- reconnecting -----

describe('useRoom: reconnecting', () => {
  it('recovers with a new snapshot without joining again', async () => {
    const m1 = makeMessage({ id: 'm1', sentAt: '2026-11-28T11:00:01.000Z' });
    const m2 = makeMessage({ id: 'm2', sentAt: '2026-11-28T11:00:02.000Z' });
    svc.getMessages.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce([m1, m2]);
    const hook = await goLive();
    await emit(hook.connection, { type: 'message', message: m1 });
    await setStatus(hook.connection, 'reconnecting');
    expect(hook.result.current.status).toBe('reconnecting');
    await setStatus(hook.connection, 'open');
    await emit(hook.connection, { type: 'snapshot', state: makeRoomState({ queue: [NEXT] }) });
    expect(hook.result.current.status).toBe('live');
    expect(hook.result.current.queue).toEqual([NEXT]);
    expect(ids(hook.result.current.messages)).toEqual(['m1', 'm2']);
    expect(hook.result.current.historyError).toBe(false);
    expect(svc.join).toHaveBeenCalledTimes(1);
    expect(svc.getMessages).toHaveBeenCalledTimes(2);
  });
});

// ----- sync -----

describe('useRoom: position sync', () => {
  it('advances while playing', async () => {
    const hook = await goLive();
    expect(hook.result.current.positionMs).toBe(0);
    await wait(3000);
    expect(hook.result.current.positionMs).toBe(3000);
  });

  it('corrects for the difference between the server and device clocks', async () => {
    const server = START.getTime() + 10_000;
    const hook = await goLive(
      makeRoomState({
        playback: makePlayback({
          positionMs: 1000,
          updatedAt: new Date(server - 5000).toISOString(),
          serverTime: new Date(server).toISOString(),
        }),
      }),
    );
    expect(hook.result.current.positionMs).toBe(6000);
  });

  it('stands still while paused', async () => {
    const hook = await goLive(
      makeRoomState({ playback: makePlayback({ isPlaying: false, positionMs: 4000 }) }),
    );
    await wait(5000);
    expect(hook.result.current.positionMs).toBe(4000);
  });

  it('never passes the end of the song', async () => {
    const hook = await goLive(
      makeRoomState({ playback: makePlayback({ positionMs: SONG.durationMs - 1000 }) }),
    );
    await wait(5000);
    expect(hook.result.current.positionMs).toBe(SONG.durationMs);
  });

  it('never goes below zero', async () => {
    const hook = await goLive(
      makeRoomState({
        playback: makePlayback({ updatedAt: new Date(START.getTime() + 5000).toISOString() }),
      }),
    );
    expect(hook.result.current.positionMs).toBe(0);
  });

  it('follows a new play state', async () => {
    const hook = await goLive();
    await emit(hook.connection, {
      type: 'play_state',
      playback: makePlayback({ song: NEXT, positionMs: 2000 }),
    });
    expect(hook.result.current.playback?.song).toEqual(NEXT);
    expect(hook.result.current.positionMs).toBe(2000);
  });
});

// ----- room events -----

describe('useRoom: room events', () => {
  it('adds and removes members and keeps the listener count', async () => {
    const hook = await goLive();
    const ada = makeMember({ id: 'u3', displayName: 'Ada' });
    await emit(hook.connection, { type: 'member_joined', member: ada });
    await emit(hook.connection, { type: 'member_joined', member: ada });
    expect(memberIds(hook)).toEqual(['u9', 'u1', 'u3']);
    expect(hook.result.current.room?.listenerCount).toBe(3);
    await emit(hook.connection, { type: 'member_left', userId: 'u3' });
    await emit(hook.connection, { type: 'member_left', userId: 'unknown' });
    expect(memberIds(hook)).toEqual(['u9', 'u1']);
    expect(hook.result.current.room?.listenerCount).toBe(2);
  });

  it('updates the queue', async () => {
    const hook = await goLive();
    await emit(hook.connection, { type: 'queue_updated', queue: [NEXT] });
    expect(hook.result.current.queue).toEqual([NEXT]);
  });

  it('makes the user host when the host changes to them', async () => {
    const hook = await goLive();
    await emit(hook.connection, { type: 'host_changed', hostId: 'u1', hostName: 'Taha' });
    expect(hook.result.current.isHost).toBe(true);
    expect(hook.result.current.room).toMatchObject({ hostId: 'u1', hostName: 'Taha' });
  });

  it('tracks join requests and drops them when hosting ends', async () => {
    const hook = await goLive(makeHostState());
    const request = makeJoinRequest();
    await emit(hook.connection, { type: 'join_requested', request });
    await emit(hook.connection, { type: 'join_requested', request });
    await emit(hook.connection, { type: 'join_requested', request: makeJoinRequest({ id: 'j2' }) });
    expect(hook.result.current.joinRequests.map((r) => r.id)).toEqual(['j1', 'j2']);
    await emit(hook.connection, { type: 'join_request_removed', requestId: 'j1' });
    expect(hook.result.current.joinRequests.map((r) => r.id)).toEqual(['j2']);
    await emit(hook.connection, { type: 'host_changed', hostId: 'u9', hostName: 'melis' });
    expect(hook.result.current.joinRequests).toEqual([]);
  });

  it.each([
    [{ type: 'kicked' } as const, 'kicked'],
    [{ type: 'banned' } as const, 'banned'],
    [{ type: 'room_ended' } as const, 'ended'],
  ])('ends with %o', async (event, status) => {
    const hook = await goLive();
    await emit(hook.connection, event);
    expect(hook.result.current.status).toBe(status);
    expect(hook.connection.disconnect).toHaveBeenCalled();
    await emit(hook.connection, { type: 'snapshot', state: makeRoomState() });
    expect(hook.result.current.status).toBe(status);
  });

  it('exposes and clears a command error', async () => {
    const hook = await goLive();
    await emit(hook.connection, { type: 'error', code: 'not_host' });
    expect(hook.result.current.commandError).toBe('not_host');
    expect(hook.result.current.status).toBe('live');
    await run(() => hook.result.current.clearCommandError());
    expect(hook.result.current.commandError).toBeNull();
  });
});

// ----- actions -----

describe('useRoom: actions', () => {
  it('sends trimmed chat messages and reports whether it sent', async () => {
    const hook = await goLive();
    let sent: boolean | undefined;
    await run(() => {
      sent = hook.result.current.sendChat('  hi  ');
    });
    expect(sent).toBe(true);
    expect(hook.connection.send).toHaveBeenCalledWith({ type: 'chat', text: 'hi' });
  });

  it.each([
    ['', false],
    ['    ', false],
    ['a'.repeat(301), false],
    ['a'.repeat(300), true],
  ])('limits the message length (%#)', async (text, expected) => {
    const hook = await goLive();
    expect(hook.result.current.sendChat(text)).toBe(expected);
    expect(hook.result.current.whisper('u9', text)).toBe(expected);
    expect(hook.connection.send).toHaveBeenCalledTimes(expected ? 2 : 0);
  });

  it('whispers to others but not to oneself', async () => {
    const hook = await goLive();
    expect(hook.result.current.whisper('u1', 'me')).toBe(false);
    expect(hook.result.current.whisper('u9', ' psst ')).toBe(true);
    expect(hook.connection.send.mock.calls).toEqual([
      [{ type: 'whisper', toUserId: 'u9', text: 'psst' }],
    ]);
  });

  it('lets only listeners request songs', async () => {
    const listener = await goLive();
    await run(() => listener.result.current.requestSong('s2'));
    expect(listener.connection.send).toHaveBeenCalledWith({ type: 'request_song', songId: 's2' });
    const host = await goLive(makeHostState());
    await run(() => host.result.current.requestSong('s2'));
    expect(host.connection.send).not.toHaveBeenCalled();
  });

  const hostActions = (hook: Hook) => {
    const room = hook.result.current;
    room.resolveRequest('m1', true);
    room.addSong('s2');
    room.playPause();
    room.skip();
    room.kick('u9');
    room.ban('u9');
    room.resolveJoin('j1', false);
  };

  it('ignores host actions from a listener', async () => {
    const hook = await goLive();
    await run(() => hostActions(hook));
    expect(hook.connection.send).not.toHaveBeenCalled();
  });

  it('sends host actions', async () => {
    const state = makeHostState();
    const hook = await goLive(state);
    await run(() => hostActions(hook));
    expect(hook.connection.send.mock.calls.map(([command]) => command)).toEqual([
      { type: 'resolve_request', messageId: 'm1', approve: true },
      { type: 'add_song', songId: 's2' },
      { type: 'pause' },
      { type: 'skip' },
      { type: 'kick', userId: 'u9' },
      { type: 'ban', userId: 'u9' },
      { type: 'resolve_join', requestId: 'j1', approve: false },
    ]);
  });

  it('resumes when paused', async () => {
    const hook = await goLive(makeHostState({ playback: makePlayback({ isPlaying: false }) }));
    await run(() => hook.result.current.playPause());
    expect(hook.connection.send).toHaveBeenCalledWith({ type: 'play' });
  });

  it('never kicks or bans the user themselves', async () => {
    const hook = await goLive(makeHostState());
    await run(() => {
      hook.result.current.kick('u1');
      hook.result.current.ban('u1');
    });
    expect(hook.connection.send).not.toHaveBeenCalled();
  });

  it('does nothing unless live', async () => {
    const hook = await goLive(makeHostState());
    await setStatus(hook.connection, 'reconnecting');
    await run(() => hostActions(hook));
    expect(hook.result.current.sendChat('hi')).toBe(false);
    expect(hook.connection.send).not.toHaveBeenCalled();
  });

  it('gives the invite link to the host only', async () => {
    const host = await goLive(makeHostState());
    await expect(host.result.current.getInviteLink()).resolves.toBe('interlude://room/r1');
    expect(svc.getInviteLink).toHaveBeenCalledWith('r1');
    svc.getInviteLink.mockClear();
    const listener = await goLive();
    await expect(listener.result.current.getInviteLink()).resolves.toBeNull();
    expect(svc.getInviteLink).not.toHaveBeenCalled();
  });
});

// ----- leaving -----

describe('useRoom: leaving', () => {
  const leaveCalls = (connection: FakeRoomConnection) =>
    connection.send.mock.calls.filter(([command]) => command.type === 'leave');

  it('sends leave once, even when it closes afterwards', async () => {
    const hook = await goLive();
    await run(() => hook.result.current.leave());
    await run(() => hook.result.current.leave());
    await hook.unmount();
    expect(leaveCalls(hook.connection)).toHaveLength(1);
    expect(hook.connection.disconnect).toHaveBeenCalled();
  });

  it('leaves when it closes while live', async () => {
    const hook = await goLive();
    await hook.unmount();
    expect(leaveCalls(hook.connection)).toHaveLength(1);
    expect(hook.connection.disconnect).toHaveBeenCalled();
  });

  it('only disconnects when it closes while waiting for approval', async () => {
    svc.join.mockResolvedValue({ status: 'pending', requestId: 'j1' });
    const hook = await mount('tok');
    await waitFor(() => expect(hook.result.current.status).toBe('pending_approval'));
    await hook.unmount();
    expect(hook.connection.send).not.toHaveBeenCalled();
    expect(hook.connection.disconnect).toHaveBeenCalled();
  });

  it('only disconnects while reconnecting', async () => {
    const hook = await goLive();
    await setStatus(hook.connection, 'reconnecting');
    await hook.unmount();
    expect(hook.connection.send).not.toHaveBeenCalled();
    expect(hook.connection.disconnect).toHaveBeenCalled();
  });
});

// ----- personal player -----

describe('useRoom: personal player', () => {
  it('is cleared on the first live state only', async () => {
    const hook = await mount();
    await waitFor(() => expect(hook.connection.connect).toHaveBeenCalled());
    expect(player.clear).not.toHaveBeenCalled();
    await emit(hook.connection, { type: 'snapshot', state: makeRoomState() });
    expect(player.clear).toHaveBeenCalledTimes(1);
    await setStatus(hook.connection, 'reconnecting');
    await emit(hook.connection, { type: 'snapshot', state: makeRoomState() });
    expect(player.clear).toHaveBeenCalledTimes(1);
  });

  it('keeps playing while approval is pending', async () => {
    svc.join.mockResolvedValue({ status: 'pending', requestId: 'j1' });
    const hook = await mount('tok');
    await waitFor(() => expect(hook.result.current.status).toBe('pending_approval'));
    await emit(hook.connection, { type: 'join_declined' });
    expect(player.clear).not.toHaveBeenCalled();
  });

  it('keeps playing when joining fails', async () => {
    svc.join.mockRejectedValue(new RoomError('room_private', 'no'));
    const hook = await mount();
    await waitFor(() => expect(hook.result.current.status).toBe('error'));
    expect(player.clear).not.toHaveBeenCalled();
  });
});

// ----- listening reports -----

describe('useRoom: listening reports', () => {
  const report = (o: Record<string, unknown> = {}) => ({
    songId: 's1',
    roomId: 'r1',
    startedAt: START.toISOString(),
    durationListenedMs: 10_000,
    skipped: true,
    ...o,
  });

  const leave = (hook: Hook) => run(() => hook.result.current.leave());

  it('reports the start of a listen once', async () => {
    const hook = await goLive();
    await wait(5000);
    await leave(hook);
    expect(listening.reportStart.mock.calls).toEqual([
      [{ songId: 's1', roomId: 'r1', startedAt: START.toISOString() }],
    ]);
  });

  it('neither counts nor advances a song that cannot be heard', async () => {
    const hook = await goLive(
      makeRoomState({ playback: makePlayback({ positionMs: 1000, audible: false }) }),
    );
    await wait(10_000);
    expect(hook.result.current.positionMs).toBe(1000);
    await leave(hook);
    expect(listening.reportStart).not.toHaveBeenCalled();
    expect(listening.report).not.toHaveBeenCalled();
  });

  it('reports the heard time, not the song position', async () => {
    const hook = await goLive(
      makeRoomState({ playback: makePlayback({ positionMs: 60_000 }) }),
    );
    await wait(10_000);
    await leave(hook);
    expect(listening.report.mock.calls).toEqual([[report()]]);
  });

  it('does not count paused time', async () => {
    const hook = await goLive();
    await wait(5000);
    await emit(hook.connection, {
      type: 'play_state',
      playback: makePlayback({ isPlaying: false, positionMs: 5000 }),
    });
    await wait(20_000);
    await emit(hook.connection, {
      type: 'play_state',
      playback: makePlayback({ positionMs: 5000 }),
    });
    await wait(3000);
    await leave(hook);
    expect(listening.report.mock.calls).toEqual([[report({ durationListenedMs: 8000 })]]);
  });

  it('does not count time spent reconnecting', async () => {
    const hook = await goLive();
    await wait(5000);
    await setStatus(hook.connection, 'reconnecting');
    await wait(30_000);
    await emit(hook.connection, {
      type: 'snapshot',
      state: makeRoomState({ playback: makePlayback({ positionMs: 35_000 }) }),
    });
    await wait(3000);
    await leave(hook);
    expect(listening.report.mock.calls).toEqual([[report({ durationListenedMs: 8000 })]]);
  });

  it('reports nothing when nothing was heard', async () => {
    const hook = await goLive(makeRoomState({ playback: makePlayback({ isPlaying: false }) }));
    await wait(5000);
    await leave(hook);
    expect(listening.report).not.toHaveBeenCalled();
  });

  it('starts the listen when the user begins to hear the song', async () => {
    const hook = await goLive(makeRoomState({ playback: makePlayback({ isPlaying: false }) }));
    await wait(7000);
    await emit(hook.connection, { type: 'play_state', playback: makePlayback() });
    await wait(10_000);
    await leave(hook);
    expect(listening.report).toHaveBeenCalledWith(
      report({ startedAt: new Date(START.getTime() + 7000).toISOString() }),
    );
  });

  it('is not skipped when the song changes near its end', async () => {
    const hook = await goLive(
      makeRoomState({ playback: makePlayback({ positionMs: SONG.durationMs - 5000 }) }),
    );
    await wait(4000);
    await emit(hook.connection, { type: 'play_state', playback: makePlayback({ song: NEXT }) });
    expect(listening.report.mock.calls).toEqual([
      [report({ durationListenedMs: 4000, skipped: false })],
    ]);
  });

  it('is skipped when the song changes early, and the next listen starts', async () => {
    const hook = await goLive();
    await wait(10_000);
    await emit(hook.connection, { type: 'play_state', playback: makePlayback({ song: NEXT }) });
    expect(listening.report).toHaveBeenLastCalledWith(report());
    await wait(6000);
    await leave(hook);
    expect(listening.report).toHaveBeenLastCalledWith(
      report({
        songId: 's2',
        startedAt: new Date(START.getTime() + 10_000).toISOString(),
        durationListenedMs: 6000,
      }),
    );
  });

  it('opens a new listen when the same song starts again', async () => {
    const hook = await goLive(
      makeRoomState({ playback: makePlayback({ positionMs: SONG.durationMs - 3000 }) }),
    );
    await wait(3000);
    await emit(hook.connection, { type: 'play_state', playback: makePlayback() });
    await wait(10_000);
    await leave(hook);
    expect(listening.report.mock.calls.map(([e]) => [e.durationListenedMs, e.skipped])).toEqual([
      [3000, false],
      [10_000, true],
    ]);
  });

  it('closes the listen when the queue runs out', async () => {
    const hook = await goLive(
      makeRoomState({ playback: makePlayback({ positionMs: SONG.durationMs - 3000 }) }),
    );
    await wait(3000);
    await emit(hook.connection, {
      type: 'play_state',
      playback: makePlayback({ song: null, isPlaying: false }),
    });
    expect(listening.report).toHaveBeenCalledWith(
      report({ durationListenedMs: 3000, skipped: false }),
    );
  });

  it.each(['kicked', 'banned', 'room_ended'] as const)('closes the listen on %s', async (type) => {
    const hook = await goLive();
    await wait(10_000);
    await emit(hook.connection, { type });
    await hook.unmount();
    expect(listening.report.mock.calls).toEqual([[report()]]);
  });

  it('closes the listen when the hook closes', async () => {
    const hook = await goLive();
    await wait(10_000);
    await hook.unmount();
    expect(listening.report.mock.calls).toEqual([[report()]]);
  });

  it('is not disturbed by a failed report', async () => {
    listening.report.mockRejectedValue(new Error('x'));
    const hook = await goLive();
    await wait(10_000);
    await emit(hook.connection, { type: 'play_state', playback: makePlayback({ song: NEXT }) });
    expect(hook.result.current.status).toBe('live');
  });
});