// Owner: D (Kağan Temur). Room chat on the web (WBS-10.2, FR-30), laid out
// like the mobile room screen. Written before the code (test-first).
// Protocol: src/backend/apps/rooms/README.md, "Chat (WBS-10.2)".

import { readdirSync, readFileSync } from 'node:fs';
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

const myRoom: RoomDetail = {
  ...room,
  host: me,
  is_private: true,
  auto_approve: false,
  participants: [{ user: me, joined_at: room.created_at }],
  participant_count: 1,
};

let nextId = 100;
function message(overrides: Record<string, unknown> = {}) {
  nextId += 1;
  return {
    id: nextId,
    kind: 'text',
    author: guest,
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

/** Opens room 42 as a participant and delivers the snapshot. */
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
const sendButton = () => screen.getByRole('button', { name: 'Send' });

beforeEach(() => {
  fetchMock.mockReset();
  MockWebSocket.instances = [];
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('WebSocket', MockWebSocket);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Room chat', () => {
  it('shows recent messages from the snapshot, oldest first', async () => {
    await inRoom(room, [
      message({ text: 'first' }),
      message({ kind: 'system', author: null, text: 'mert joined the room' }),
      message({ author: me, text: 'hi all' }),
    ]);
    const items = within(chat()).getAllByRole('listitem');
    expect(items.map((item) => item.textContent)).toEqual([
      'mertfirst',
      'mert joined the room',
      'Youhi all',
    ]);
    expect(items[1]).toHaveClass('room-chat-system');
  });

  it('merges back-to-back messages from one person into a group', async () => {
    await inRoom(room, [
      message({ text: 'one' }),
      message({ text: 'two' }),
      message({ author: me, text: 'mine' }),
    ]);
    const [first, second, mine] = within(chat()).getAllByRole('listitem');
    expect(first).not.toHaveClass('room-chat-grouped');
    expect(first).not.toHaveClass('room-chat-group-end');
    expect(second).toHaveClass('room-chat-grouped', 'room-chat-group-end');
    // The name stays for screen readers.
    expect(second).toHaveTextContent('mert');
    expect(mine).toHaveClass('room-chat-own', 'room-chat-group-end');
    expect(mine).not.toHaveClass('room-chat-grouped');
  });

  it('says so when nobody has written yet', async () => {
    await inRoom();
    expect(within(chat()).getByText('No messages yet. Say hi!')).toBeInTheDocument();
  });

  it('sends a message with Enter and shows it straight away', async () => {
    const socket = await inRoom();
    fireEvent.change(input(), { target: { value: '  hello room  ' } });
    fireEvent.keyDown(input(), { key: 'Enter' });

    const [sent] = socket.sent('chat.send');
    expect(sent.payload.text).toBe('hello room');
    expect(typeof sent.payload.client_id).toBe('string');
    expect(input()).toHaveValue('');

    const pending = within(chat()).getByText('hello room').closest('li')!;
    expect(pending).toHaveClass('room-chat-pending');

    // The server echoes it back to this socket with the same client_id.
    socket.emit('chat.message', {
      message: message({ author: me, text: 'hello room', client_id: sent.payload.client_id }),
    });
    const saved = within(chat()).getAllByText('hello room');
    expect(saved).toHaveLength(1);
    expect(saved[0].closest('li')).not.toHaveClass('room-chat-pending');
  });

  it('sends with the Send button too, and not when empty', async () => {
    const socket = await inRoom();
    expect(sendButton()).toBeDisabled();
    fireEvent.change(input(), { target: { value: '   ' } });
    expect(sendButton()).toBeDisabled();
    fireEvent.change(input(), { target: { value: 'yo' } });
    fireEvent.click(sendButton());
    expect(socket.sent('chat.send')).toHaveLength(1);
  });

  it('limits messages to 500 characters', async () => {
    await inRoom();
    expect(input()).toHaveAttribute('maxLength', '500');
  });

  it('shows other people\'s messages as they arrive', async () => {
    const socket = await inRoom();
    socket.emit('chat.message', { message: message({ text: 'love this' }) });
    expect(within(chat()).getByText('love this')).toBeInTheDocument();
    expect(within(chat()).getByText('mert')).toBeInTheDocument();
  });

  it('explains when you are sending too fast and keeps your text', async () => {
    const socket = await inRoom();
    fireEvent.change(input(), { target: { value: 'spam' } });
    fireEvent.keyDown(input(), { key: 'Enter' });
    socket.emit('error', { code: 'slow_down', message: 'Slow down.' });

    expect(screen.getByRole('status', { name: 'Chat notice' }))
      .toHaveTextContent('You are sending messages too fast. Wait a moment.');
    expect(within(chat()).queryByText('spam')).not.toBeInTheDocument();
    expect(input()).toHaveValue('spam');
  });

  it('shows song requests with their status', async () => {
    await inRoom(room, [
      message({
        kind: 'request',
        text: '',
        song: { id: 3, title: 'Blue Hour' },
        request_status: 'pending',
      }),
    ]);
    const item = within(chat()).getByText('Blue Hour').closest('li')!;
    expect(item).toHaveTextContent('mert requested');
    expect(item).toHaveTextContent('Waiting for host');
  });

  it('cannot be used while reconnecting', async () => {
    const socket = await inRoom();
    socket.serverClose(1006);
    await waitFor(() => expect(input()).toBeDisabled());
    expect(sendButton()).toBeDisabled();
  });

  it('loads earlier messages on request', async () => {
    const recent = Array.from({ length: 50 }, (_, i) => message({ text: `m${i}` }));
    await inRoom(room, recent);
    fetchMock.mockResolvedValueOnce(json({
      results: [
        message({ id: 2, text: 'older two', created_at: '2026-12-05T09:00:02Z' }),
        message({ id: 1, text: 'older one', created_at: '2026-12-05T09:00:01Z' }),
      ],
      next_before: null,
    }));

    fireEvent.click(screen.getByRole('button', { name: 'Load earlier messages' }));

    expect(await within(chat()).findByText('older one')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenLastCalledWith(
      expect.stringMatching(new RegExp(`/rooms/42/messages/\\?before=${recent[0].id}$`)),
      expect.objectContaining({ method: 'GET' }),
    );
    const texts = within(chat()).getAllByRole('listitem').map((li) => li.textContent);
    expect(texts.slice(0, 3)).toEqual(['mertolder one', 'mertolder two', 'mertm0']);
    expect(screen.queryByRole('button', { name: 'Load earlier messages' })).not.toBeInTheDocument();
  });

  it('offers no earlier messages when the room has fewer than a page', async () => {
    await inRoom(room, [message()]);
    expect(screen.queryByRole('button', { name: 'Load earlier messages' })).not.toBeInTheDocument();
  });

  it('is not shown to people who have not joined', async () => {
    fetchMock.mockResolvedValueOnce(json({
      ...room,
      participants: room.participants.filter(({ user }) => user.id !== me.id),
    }));
    openAt('/rooms/42');
    await screen.findByRole('button', { name: 'Join room' });
    expect(screen.queryByRole('log', { name: 'Room chat' })).not.toBeInTheDocument();
    expect(screen.getByText('Join the room to chat.')).toBeInTheDocument();
  });
});

describe('Join requests in the chat (host)', () => {
  const request = {
    id: 81,
    user: { id: 19, username: 'waiting-listener' },
    created_at: '2026-12-05T10:30:00Z',
  };

  it('appear as cards in the chat with Approve and Decline', async () => {
    const socket = await inRoom(myRoom);
    socket.emit('join_request.created', { request });

    const card = within(chat()).getByText('waiting-listener').closest('li')!;
    expect(card).toHaveTextContent('waiting-listener wants to join');
    fireEvent.click(within(card).getByRole('button', { name: 'Approve' }));
    expect(socket.sent('join_request.approve')).toEqual([
      { type: 'join_request.approve', payload: { request_id: 81 } },
    ]);

    socket.emit('join_request.resolved', { request_id: 81, outcome: 'approved' });
    expect(within(chat()).queryByText('waiting-listener')).not.toBeInTheDocument();
  });

  it('replace the separate join-requests panel', async () => {
    await inRoom(myRoom);
    expect(screen.queryByRole('heading', { name: /Join requests/ })).not.toBeInTheDocument();
  });
});

// Room audio has its own tests (useRoomMedia.test.ts); keep it off the network here.
vi.mock('../../src/features/rooms/useRoomMedia', () => ({
  useRoomMedia: () => ({ status: 'idle', state: null, blocked: false, startAudio: () => {} }),
}));

describe('Styles', () => {
  it('never use an --ink fill as a text colour', () => {
    // --ink-1..3 are nearly transparent whites for backgrounds. The Reply button's icon was
    // drawn in one, so nobody could see it.
    const folder = 'src/features/rooms/';
    for (const file of readdirSync(folder).filter((name) => name.endsWith('.css'))) {
      expect(readFileSync(folder + file, 'utf8')).not.toMatch(/[;{\s]color:\s*var\(--ink-[1-3]/);
    }
  });
});
