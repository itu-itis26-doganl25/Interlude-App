// Owner: D (Kağan Temur). Whispers, kick and ban on the web room page
// (WBS-10.5, FR-61, FR-62). Written before the code (test-first).
// Protocol: src/backend/apps/rooms/README.md, "Whispers" and "Kick and ban".

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppRoutes } from '../../src/app/AppRoutes';
import { SessionProvider } from '../../src/auth/SessionContext';
import type { RoomDetail } from '../../src/features/rooms/api';

const me = { id: 7, username: 'listener' };
const host = { id: 1, username: 'host-user' };
const guest = { id: 9, username: 'mert' };

const room: RoomDetail = {
  id: 42,
  name: 'Late Night Sessions',
  host,
  participant_count: 3,
  capacity: 10,
  current_song: null,
  is_private: false,
  auto_approve: true,
  invite_token: null,
  created_at: '2026-12-05T10:00:00Z',
  participants: [
    { user: host, joined_at: '2026-12-05T10:00:00Z' },
    { user: me, joined_at: '2026-12-05T10:01:00Z' },
    { user: guest, joined_at: '2026-12-05T10:02:00Z' },
  ],
};

/** The same room with me as host. */
const myRoom: RoomDetail = {
  ...room,
  host: me,
  participants: [
    { user: me, joined_at: '2026-12-05T10:00:00Z' },
    { user: guest, joined_at: '2026-12-05T10:02:00Z' },
  ],
  participant_count: 2,
};

let nextId = 100;
function message(overrides: Record<string, unknown> = {}) {
  nextId += 1;
  return {
    id: nextId,
    kind: 'text',
    author: guest,
    recipient: null,
    text: 'this song!',
    song: null,
    request_status: null,
    created_at: new Date(Date.UTC(2026, 11, 5, 10) + nextId * 1000).toISOString(),
    ...overrides,
  };
}

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readyState = MockWebSocket.OPEN;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  send = vi.fn();
  close = vi.fn(() => {
    this.readyState = MockWebSocket.CLOSED;
  });

  constructor(public readonly url: string) {
    MockWebSocket.instances.push(this);
    queueMicrotask(() => {
      if (this.readyState === MockWebSocket.OPEN) this.onopen?.();
    });
  }

  emit(type: string, payload: Record<string, unknown> = {}) {
    act(() => {
      this.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ type, payload }) }));
    });
  }

  serverClose(code: number) {
    act(() => {
      this.readyState = MockWebSocket.CLOSED;
      this.onclose?.(new CloseEvent('close', { code }));
    });
  }

  sent(type: string) {
    return this.send.mock.calls
      .map(([data]) => JSON.parse(String(data)))
      .filter((m: { type: string }) => m.type === type);
  }
}

const fetchMock = vi.fn<typeof fetch>();

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function openAt(path: string) {
  return render(
    <SessionProvider initialValue={{ status: 'authenticated', role: 'listener', userId: '7' }}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </SessionProvider>,
  );
}

async function inRoom(detail: RoomDetail = room, recent: unknown[] = []) {
  fetchMock.mockResolvedValueOnce(json(detail));
  openAt('/rooms/42');
  await waitFor(() => expect(MockWebSocket.instances.length).toBeGreaterThan(0));
  const socket = MockWebSocket.instances[MockWebSocket.instances.length - 1];
  await waitFor(() => expect(screen.getByRole('textbox', { name: 'Message' })).toBeEnabled());
  socket.emit('room.snapshot', { ...detail, recent_messages: recent });
  return socket;
}

const chat = () => screen.getByRole('log', { name: 'Room chat' });
const input = () => screen.getByRole('textbox', { name: 'Message' });
const participants = () => screen.getByRole('list', { name: 'Participants' });

/** Opens the ⋯ options of a participant in the list. */
function optionsFor(name: string) {
  fireEvent.click(within(participants()).getByRole('button', { name: `Options for ${name}` }));
}

function type(text: string) {
  fireEvent.change(input(), { target: { value: text } });
  fireEvent.keyDown(input(), { key: 'Enter' });
}

beforeEach(() => {
  fetchMock.mockReset();
  MockWebSocket.instances = [];
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('WebSocket', MockWebSocket);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

// --------------------------------------------------------------------------
// Whispers (FR-61)
// --------------------------------------------------------------------------
describe('Whispers', () => {
  it('can be started from the participant list, but not to yourself', async () => {
    await inRoom();
    const list = participants();
    expect(within(list).queryByRole('button', { name: 'Options for listener' })).not.toBeInTheDocument();
    optionsFor('host-user');
    expect(within(list).getByRole('button', { name: 'Whisper to host-user' })).toBeInTheDocument();
    optionsFor('mert');
    expect(within(list).getByRole('button', { name: 'Whisper to mert' })).toBeInTheDocument();
    expect(within(list).queryByRole('button', { name: 'Whisper to host-user' })).not.toBeInTheDocument();
  });

  it('sends chat.whisper to the chosen person and shows it straight away', async () => {
    const socket = await inRoom();
    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Whisper to mert' }));
    expect(screen.getByText('Whispering to mert')).toBeInTheDocument();

    type('psst');
    expect(socket.sent('chat.whisper')).toEqual([
      { type: 'chat.whisper', payload: { to: 9, text: 'psst', client_id: 'c1' } },
    ]);
    expect(socket.sent('chat.send')).toEqual([]);
    const pending = within(chat()).getByText('psst').closest('li')!;
    expect(pending).toHaveClass('room-chat-pending');
    expect(pending).toHaveClass('room-chat-whisper');
    expect(pending).toHaveTextContent('You whisper to mert');
  });

  it('replaces the greyed whisper when the server sends it back', async () => {
    const socket = await inRoom();
    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Whisper to mert' }));
    type('psst');

    socket.emit('chat.message', {
      message: { ...message({ kind: 'whisper', author: me, recipient: guest, text: 'psst' }), client_id: 'c1' },
    });
    const items = within(chat()).getAllByText('psst');
    expect(items).toHaveLength(1);
    const item = items[0].closest('li')!;
    expect(item).not.toHaveClass('room-chat-pending');
    expect(item).toHaveTextContent('You whisper to mert');
  });

  it('keeps whispering to the same person until you stop', async () => {
    const socket = await inRoom();
    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Whisper to mert' }));
    type('one');
    type('two');
    expect(socket.sent('chat.whisper')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Stop whispering' }));
    expect(screen.queryByText('Whispering to mert')).not.toBeInTheDocument();
    type('to everyone');
    expect(socket.sent('chat.send')).toEqual([
      { type: 'chat.send', payload: { text: 'to everyone', client_id: 'c3' } },
    ]);
  });

  it('shows whispers you receive, marked as private, with a reply button', async () => {
    const socket = await inRoom();
    socket.emit('chat.message', {
      message: message({ kind: 'whisper', author: guest, recipient: me, text: 'secret' }),
    });

    const item = within(chat()).getByText('secret').closest('li')!;
    expect(item).toHaveClass('room-chat-whisper');
    expect(item).toHaveTextContent('mert whispers to you');

    fireEvent.click(within(item).getByRole('button', { name: 'Reply to mert' }));
    expect(screen.getByText('Whispering to mert')).toBeInTheDocument();
  });

  it('puts whispers in a row to the same person under one label', async () => {
    const socket = await inRoom();
    for (const text of ['one', 'two', 'three']) {
      socket.emit('chat.message', {
        message: message({ kind: 'whisper', author: guest, recipient: me, text }),
      });
    }

    const [first, second, third] = ['one', 'two', 'three']
      .map((text) => within(chat()).getByText(text).closest('li')!);
    expect(first).not.toHaveClass('room-chat-grouped');
    expect(second).toHaveClass('room-chat-grouped');
    expect(third).toHaveClass('room-chat-grouped');
    // The label stays for screen readers; each line can still be answered.
    expect(second.querySelector('strong')).toHaveClass('room-chat-sr-name');
    expect(within(chat()).getAllByRole('button', { name: 'Reply to mert' })).toHaveLength(3);
  });

  it('never sends a private draft to everyone when that person leaves', async () => {
    const socket = await inRoom();
    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Whisper to mert' }));
    fireEvent.change(input(), { target: { value: 'just between us' } });

    socket.emit('participant.left', { user: guest });
    expect(screen.getByText('mert left the room')).toBeInTheDocument();
    fireEvent.keyDown(input(), { key: 'Enter' });
    fireEvent.click(screen.getByRole('button', { name: 'Send' }));

    expect(socket.sent('chat.send')).toEqual([]);
    expect(socket.sent('chat.whisper')).toEqual([]);
    expect(input()).toHaveValue('just between us');
    expect(screen.getByRole('status', { name: 'Chat notice' })).toHaveTextContent(
      'mert left the room. Your whisper was not sent.',
    );
  });

  it('writes to everyone again only after you stop whispering yourself', async () => {
    const socket = await inRoom();
    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Whisper to mert' }));
    socket.emit('participant.left', { user: guest });

    fireEvent.click(screen.getByRole('button', { name: 'Stop whispering' }));
    type('hello all');
    expect(socket.sent('chat.send')).toEqual([
      { type: 'chat.send', payload: { text: 'hello all', client_id: 'c1' } },
    ]);
  });

  it('drops a whisper draft when you reply to a public message instead', async () => {
    const socket = await inRoom();
    socket.emit('chat.message', { message: message({ text: 'public hello' }) });
    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Whisper to mert' }));
    fireEvent.change(input(), { target: { value: 'only for you' } });

    const item = within(chat()).getByText('public hello').closest('li')!;
    fireEvent.click(within(item).getByRole('button', { name: 'Reply to mert' }));

    expect(screen.queryByText('Whispering to mert')).not.toBeInTheDocument();
    expect(input()).toHaveValue('');
    expect(screen.getByRole('status', { name: 'Chat notice' })).toHaveTextContent('whisper draft was cleared');
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(socket.sent('chat.send')).toEqual([]);
    expect(socket.sent('chat.whisper')).toEqual([]);
  });

  it('drops a whisper draft when you stop whispering', async () => {
    const socket = await inRoom();
    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Whisper to mert' }));
    fireEvent.change(input(), { target: { value: 'only for you' } });

    fireEvent.click(screen.getByRole('button', { name: 'Stop whispering' }));
    expect(input()).toHaveValue('');
    fireEvent.keyDown(input(), { key: 'Enter' });
    expect(socket.sent('chat.send')).toEqual([]);
  });

  it('keeps a public draft when you start whispering', async () => {
    await inRoom();
    fireEvent.change(input(), { target: { value: 'hi everyone' } });
    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Whisper to mert' }));
    expect(input()).toHaveValue('hi everyone');
  });

  it('can whisper again if that person comes back', async () => {
    const socket = await inRoom();
    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Whisper to mert' }));
    socket.emit('participant.left', { user: guest });
    socket.emit('participant.joined', { user: guest, joined_at: '2026-12-05T11:00:00Z', online: false });

    type('welcome back');
    expect(socket.sent('chat.whisper')).toEqual([
      { type: 'chat.whisper', payload: { to: 9, text: 'welcome back', client_id: 'c1' } },
    ]);
  });

  it('notices a whisper partner who left while you were reconnecting', async () => {
    const socket = await inRoom();
    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Whisper to mert' }));
    socket.emit('room.snapshot', {
      ...room,
      participants: room.participants.filter(({ user }) => user.id !== guest.id),
      participant_count: 2,
      recent_messages: [],
    });

    type('still there?');
    expect(socket.sent('chat.whisper')).toEqual([]);
    expect(socket.sent('chat.send')).toEqual([]);
    expect(input()).toHaveValue('still there?');
  });

  it('takes the text back if that person is no longer in the room', async () => {
    const socket = await inRoom();
    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Whisper to mert' }));
    type('are you there?');

    socket.emit('error', { code: 'not_found', message: 'That person is not in the room.' });
    expect(input()).toHaveValue('are you there?');
    expect(within(chat()).queryByText('are you there?')).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Chat notice' })).toHaveTextContent(
      'That person is no longer in the room.',
    );
  });

  // Errors name the message that caused them (#157): a whisper's must be
  // handled like a chat message's, not as a room action.
  it.each([
    ['slow_down', 'You are sending messages too fast. Wait a moment.'],
    ['not_found', 'That person is no longer in the room.'],
  ])('takes the text back on a chat.whisper %s error', async (code, notice) => {
    const socket = await inRoom();
    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Whisper to mert' }));
    type('psst');

    socket.emit('error', { code, message: 'Refused.', action: 'chat.whisper' });
    expect(input()).toHaveValue('psst');
    expect(within(chat()).queryByText('psst')).not.toBeInTheDocument();
    expect(screen.getByRole('status', { name: 'Chat notice' })).toHaveTextContent(notice);
  });
});

// --------------------------------------------------------------------------
// Kick and ban (FR-62)
// --------------------------------------------------------------------------
describe('Kick and ban', () => {
  it('are offered to the host for everyone but themselves', async () => {
    await inRoom(myRoom);
    const list = participants();
    expect(within(list).queryByRole('button', { name: 'Options for listener' })).not.toBeInTheDocument();
    optionsFor('mert');
    expect(within(list).getByRole('button', { name: 'Kick mert' })).toBeInTheDocument();
    expect(within(list).getByRole('button', { name: 'Ban mert' })).toBeInTheDocument();
  });

  it('are not offered to other participants', async () => {
    await inRoom(room);
    optionsFor('mert');
    expect(screen.queryByRole('button', { name: /^Kick / })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Ban / })).not.toBeInTheDocument();
  });

  it('kick sends participant.kick', async () => {
    const socket = await inRoom(myRoom);
    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Kick mert' }));
    expect(socket.sent('participant.kick')).toEqual([
      { type: 'participant.kick', payload: { user_id: 9 } },
    ]);
  });

  it('ban asks first and sends participant.ban only when confirmed', async () => {
    const socket = await inRoom(myRoom);
    const confirm = vi.spyOn(window, 'confirm').mockReturnValueOnce(false);
    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Ban mert' }));
    expect(confirm).toHaveBeenCalledWith(expect.stringContaining('mert'));
    expect(socket.sent('participant.ban')).toEqual([]);

    confirm.mockReturnValueOnce(true);
    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Ban mert' }));
    expect(socket.sent('participant.ban')).toEqual([
      { type: 'participant.ban', payload: { user_id: 9 } },
    ]);
  });

  it('the removed person disappears from the list', async () => {
    const socket = await inRoom(myRoom);
    socket.emit('participant.left', { user: guest, reason: 'kicked' });
    expect(within(participants()).queryByText('mert')).not.toBeInTheDocument();
  });

  it('tells you when the host removed you', async () => {
    const socket = await inRoom();
    socket.emit('room.removed', { banned: false });
    socket.serverClose(4403);
    expect(await screen.findByText('The host removed you from this room.')).toBeInTheDocument();
  });

  it('tells you when the host banned you', async () => {
    const socket = await inRoom();
    socket.emit('room.removed', { banned: true });
    socket.serverClose(4403);
    expect(await screen.findByText('The host banned you from this room.')).toBeInTheDocument();
  });

  it('explains a refused join after a ban', async () => {
    fetchMock.mockResolvedValueOnce(json({
      ...room,
      participants: room.participants.filter(({ user }) => user.id !== me.id),
    }));
    openAt('/rooms/42');
    const join = await screen.findByRole('button', { name: 'Join room' });
    fetchMock.mockResolvedValueOnce(json(
      { error: { code: 'room_banned', message: 'Banned.' } },
      403,
    ));
    fireEvent.click(join);
    expect(await screen.findByRole('alert')).toHaveTextContent(
      'The host has banned you from this room.',
    );
  });
});

// Room audio has its own tests (useRoomMedia.test.ts); keep it off the network here.
vi.mock('../../src/features/rooms/useRoomMedia', () => ({
  useRoomMedia: () => ({ status: 'idle', state: null, blocked: false, startAudio: () => {} }),
}));

// --------------------------------------------------------------------------
// Room playback (WBS-11.2, FR-34): host controls on the room page
// --------------------------------------------------------------------------
const nowPlaying = () => screen.getByRole('region', { name: 'Now playing' });

describe('Room playback', () => {
  it('shows the song the host loaded and lets the host control it', async () => {
    const socket = await inRoom(myRoom);
    expect(screen.getByText('No track playing')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled();

    socket.emit('playback.changed', {
      song: { id: 4, title: 'Midnight', duration_seconds: 200 },
      playing: false,
    });
    expect(within(nowPlaying()).getByText('Midnight')).toBeInTheDocument();
    // The player bar follows the room too (room mode).
    const bar = screen.getByRole('region', { name: 'Music player' });
    expect(within(bar).getByText('Midnight')).toBeInTheDocument();
    expect(within(bar).getByText(`Playing in ${myRoom.name}`)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(socket.sent('playback.play')).toEqual([{ type: 'playback.play', payload: {} }]);
  });

  it('hides the controls from other participants', async () => {
    const socket = await inRoom(room);
    socket.emit('playback.changed', { song: { id: 4, title: 'Midnight' }, playing: true });
    expect(within(nowPlaying()).getByText('Midnight')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Play a song' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^(Play|Pause)$/ })).not.toBeInTheDocument();
  });

  it('clears the song when the room stops playing', async () => {
    const socket = await inRoom(myRoom);
    socket.emit('playback.changed', { song: { id: 4, title: 'Midnight' }, playing: true });
    socket.emit('playback.changed', { song: null, playing: false });
    expect(within(nowPlaying()).getByText('No track playing')).toBeInTheDocument();
  });

  it('clears a room audio error once playback works again', async () => {
    const socket = await inRoom(myRoom);
    socket.emit('error', {
      code: 'media_unavailable',
      message: 'Room audio is not available right now.',
      action: 'playback.play',
    });
    expect(screen.getByRole('alert')).toHaveTextContent('Room audio is not available right now.');

    socket.emit('playback.changed', { song: { id: 4, title: 'Midnight' }, playing: true });
    expect(screen.queryByText('Room audio is not available right now.')).not.toBeInTheDocument();
  });

  it('keeps other errors when playback changes', async () => {
    const socket = await inRoom(myRoom);
    socket.emit('error', {
      code: 'not_found', message: 'That person is not in the room.', action: 'participant.kick',
    });
    socket.emit('playback.changed', { song: { id: 4, title: 'Midnight' }, playing: true });
    expect(screen.getByText('That person is not in the room.')).toBeInTheDocument();
  });

  it('tells the host why a song cannot be played', async () => {
    const socket = await inRoom(myRoom);
    socket.emit('error', {
      code: 'song_unavailable',
      message: "This song can't be played in a room.",
      action: 'playback.load',
    });
    expect(screen.getByRole('alert')).toHaveTextContent("This song can't be played in a room.");
  });
});

// --------------------------------------------------------------------------
// Co-hosts: the host lets others control the music too
// --------------------------------------------------------------------------
describe('Co-hosts', () => {
  /** The room with me (listener) as a co-host. */
  const cohostRoom: RoomDetail = {
    ...room,
    participants: room.participants.map((participant) =>
      participant.user.id === me.id ? { ...participant, is_cohost: true } : participant,
    ),
  };

  it('the host makes someone a co-host and takes it back', async () => {
    const socket = await inRoom(myRoom);
    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Make mert a co-host' }));
    expect(socket.sent('participant.cohost')).toEqual([
      { type: 'participant.cohost', payload: { user_id: 9, cohost: true } },
    ]);

    socket.emit('participant.cohost', { user: guest, is_cohost: true });
    expect(within(participants()).getByText('Co-host')).toBeInTheDocument();

    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Remove mert as co-host' }));
    expect(socket.sent('participant.cohost')[1]).toEqual(
      { type: 'participant.cohost', payload: { user_id: 9, cohost: false } },
    );
    socket.emit('participant.cohost', { user: guest, is_cohost: false });
    expect(within(participants()).queryByText('Co-host')).not.toBeInTheDocument();
  });

  it('only the host can choose co-hosts', async () => {
    await inRoom(cohostRoom);
    optionsFor('mert');
    expect(screen.queryByRole('button', { name: /co-host/ })).not.toBeInTheDocument();
  });

  it('a co-host gets the music controls, but not kick or ban', async () => {
    const socket = await inRoom(cohostRoom);
    expect(within(participants()).getByText('Co-host')).toBeInTheDocument();
    socket.emit('playback.changed', {
      song: { id: 4, title: 'Midnight', duration_seconds: 200 },
      playing: false,
    });
    fireEvent.click(within(nowPlaying()).getByRole('button', { name: 'Play' }));
    expect(socket.sent('playback.play')).toEqual([{ type: 'playback.play', payload: {} }]);
    expect(within(nowPlaying()).getByRole('button', { name: 'Play a song' })).toBeInTheDocument();
    // They add songs to the queue instead of requesting them.
    expect(screen.getByRole('button', { name: /^Requests/ })).toBeInTheDocument();

    optionsFor('mert');
    expect(screen.queryByRole('button', { name: /^Kick / })).not.toBeInTheDocument();
  });

  it('a participant who becomes a co-host gets the controls straight away', async () => {
    const socket = await inRoom(room);
    expect(within(nowPlaying()).queryByRole('button', { name: 'Play a song' }))
      .not.toBeInTheDocument();
    socket.emit('participant.cohost', { user: me, is_cohost: true });
    expect(await within(nowPlaying()).findByRole('button', { name: 'Play a song' }))
      .toBeInTheDocument();
    socket.emit('participant.cohost', { user: me, is_cohost: false });
    await waitFor(() => {
      expect(within(nowPlaying()).queryByRole('button', { name: 'Play a song' }))
        .not.toBeInTheDocument();
    });
  });
});

// --------------------------------------------------------------------------
// Participant list: pictures and profile links
// --------------------------------------------------------------------------
describe('Participant list', () => {
  const withPictures: RoomDetail = {
    ...room,
    participants: [
      { user: { ...host, display_name: 'The Host', avatar_url: null }, joined_at: '2026-12-05T10:00:00Z' },
      { user: { ...me, display_name: '', avatar_url: null }, joined_at: '2026-12-05T10:01:00Z' },
      {
        user: { ...guest, display_name: 'Mert', avatar_url: 'https://cdn.test/mert.png' },
        joined_at: '2026-12-05T10:02:00Z',
      },
    ],
  };

  it("shows each person's picture, or their initials", async () => {
    await inRoom(withPictures);
    const list = participants();
    const mert = within(list).getByRole('link', { name: /mert/ });
    expect(mert.querySelector('img')).toHaveAttribute('src', 'https://cdn.test/mert.png');
    // No picture: initials instead of a generic icon.
    expect(within(list).getByRole('link', { name: /host-user/ })).toHaveTextContent('TH');
  });

  it('links the picture and name together to the profile', async () => {
    await inRoom(withPictures);
    const list = participants();
    expect(within(list).getByRole('link', { name: /mert/ })).toHaveAttribute('href', '/users/9');
    // Your own row goes to your own profile page.
    expect(within(list).getByRole('link', { name: /listener/ })).toHaveAttribute('href', '/profile');
  });

  it('keeps known pictures when a socket snapshot omits the avatar field', async () => {
    const socket = await inRoom(withPictures);
    socket.emit('room.snapshot', { ...room, recent_messages: [] });
    const mert = within(participants()).getByRole('link', { name: /mert/ });
    expect(mert.querySelector('img')).toHaveAttribute('src', 'https://cdn.test/mert.png');
  });

  it('shows the picture of someone who joins later', async () => {
    const socket = await inRoom(withPictures);
    socket.emit('participant.joined', {
      user: { id: 11, username: 'ayse', display_name: 'Ayşe', avatar_url: 'https://cdn.test/ayse.png' },
      joined_at: '2026-12-05T10:05:00Z',
    });
    const ayse = await within(participants()).findByRole('link', { name: /ayse/ });
    expect(ayse.querySelector('img')).toHaveAttribute('src', 'https://cdn.test/ayse.png');
  });
});

// --------------------------------------------------------------------------
// Replies: answer any message; the original is quoted above the reply
// --------------------------------------------------------------------------
describe('Replies', () => {
  it('replies to a message: sends reply_to and shows the quote', async () => {
    const socket = await inRoom();
    const original = message({ text: 'who picked this?' });
    socket.emit('chat.message', { message: original });

    const item = within(chat()).getByText('who picked this?').closest('li')!;
    fireEvent.click(within(item).getByRole('button', { name: 'Reply to mert' }));
    expect(screen.getByText('Replying to mert')).toBeInTheDocument();
    expect(input()).toHaveFocus();

    type('me!');
    expect(socket.sent('chat.send')).toEqual([
      { type: 'chat.send', payload: { text: 'me!', client_id: 'c1', reply_to: original.id } },
    ]);
    // The bar goes away and the line being sent already shows the quote.
    expect(screen.queryByText('Replying to mert')).not.toBeInTheDocument();
    const pending = within(chat()).getByText('me!').closest('li')!;
    expect(within(pending).getByRole('button', { name: 'In reply to mert: who picked this?' }))
      .toBeInTheDocument();
  });

  it('shows the quote on replies from the server', async () => {
    const socket = await inRoom();
    const original = message({ text: 'first!' });
    socket.emit('chat.message', { message: original });
    socket.emit('chat.message', {
      message: message({
        author: me, text: 'second',
        reply_to: { id: original.id, kind: 'text', author: guest, text: 'first!' },
      }),
    });

    const reply = within(chat()).getByText('second').closest('li')!;
    const quote = within(reply).getByRole('button', { name: 'In reply to mert: first!' });
    const target = within(chat()).getByText('first!', { selector: '.room-chat-bubble-body > span *, .room-chat-bubble-body > span' }).closest('li')!;
    fireEvent.click(quote);
    expect(target).toHaveClass('room-chat-flash');
  });

  it('can be cancelled with the button or Escape', async () => {
    const socket = await inRoom();
    socket.emit('chat.message', { message: message({ text: 'hello' }) });
    const item = within(chat()).getByText('hello').closest('li')!;

    fireEvent.click(within(item).getByRole('button', { name: 'Reply to mert' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel reply' }));
    expect(screen.queryByText('Replying to mert')).not.toBeInTheDocument();

    fireEvent.click(within(item).getByRole('button', { name: 'Reply to mert' }));
    fireEvent.keyDown(input(), { key: 'Escape' });
    expect(screen.queryByText('Replying to mert')).not.toBeInTheDocument();

    type('plain');
    expect(socket.sent('chat.send')[0].payload).not.toHaveProperty('reply_to');
  });

  it('answers a whisper with a whisper back to that person', async () => {
    const socket = await inRoom();
    const secret = message({ kind: 'whisper', author: guest, recipient: me, text: 'psst' });
    socket.emit('chat.message', { message: secret });

    const item = within(chat()).getByText('psst').closest('li')!;
    fireEvent.click(within(item).getByRole('button', { name: 'Reply to mert' }));
    expect(screen.getByText('Whispering to mert')).toBeInTheDocument();

    type('what?');
    expect(socket.sent('chat.whisper')).toEqual([
      { type: 'chat.whisper', payload: { to: 9, text: 'what?', client_id: 'c1', reply_to: secret.id } },
    ]);
    expect(socket.sent('chat.send')).toEqual([]);
  });

  it('drops a quoted whisper when you stop whispering, so it is never sent to everyone', async () => {
    const socket = await inRoom();
    socket.emit('chat.message', {
      message: message({ kind: 'whisper', author: guest, recipient: me, text: 'psst' }),
    });
    const item = within(chat()).getByText('psst').closest('li')!;
    fireEvent.click(within(item).getByRole('button', { name: 'Reply to mert' }));

    fireEvent.click(screen.getByRole('button', { name: 'Stop whispering' }));
    expect(screen.queryByText('Replying to mert')).not.toBeInTheDocument();
    type('hello all');
    expect(socket.sent('chat.send')[0].payload).not.toHaveProperty('reply_to');
  });

  it('replying to a public message while whispering goes to everyone', async () => {
    const socket = await inRoom();
    socket.emit('chat.message', { message: message({ text: 'hello room' }) });
    optionsFor('mert');
    fireEvent.click(screen.getByRole('button', { name: 'Whisper to mert' }));

    const item = within(chat()).getByText('hello room').closest('li')!;
    fireEvent.click(within(item).getByRole('button', { name: 'Reply to mert' }));
    expect(screen.queryByText('Whispering to mert')).not.toBeInTheDocument();
    type('hi');
    expect(socket.sent('chat.whisper')).toEqual([]);
    expect(socket.sent('chat.send')).toHaveLength(1);
  });

  it('can reply to your own message', async () => {
    const socket = await inRoom();
    socket.emit('chat.message', { message: message({ author: me, text: 'mine' }) });
    const item = within(chat()).getByText('mine').closest('li')!;
    fireEvent.click(within(item).getByRole('button', { name: 'Reply to your message' }));
    expect(screen.getByText('Replying to yourself')).toBeInTheDocument();
  });

  it('sends the message without the quote if the server refuses the reply', async () => {
    const socket = await inRoom();
    const original = message({ text: 'soon gone' });
    socket.emit('chat.message', { message: original });
    const item = within(chat()).getByText('soon gone').closest('li')!;
    fireEvent.click(within(item).getByRole('button', { name: 'Reply to mert' }));
    type('answer');

    socket.emit('error', {
      code: 'message_invalid', message: "You can't reply to that message.", action: 'chat.send',
    });
    expect(await screen.findByText("You can't reply to that message.")).toBeInTheDocument();
    expect(input()).toHaveValue('answer');
    expect(screen.queryByText('Replying to mert')).not.toBeInTheDocument();
  });
});
