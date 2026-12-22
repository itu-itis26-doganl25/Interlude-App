// Owner: B (Lara Doğan). Song Requests Integration (WBS-9.7, FR-58).

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppRoutes } from '../../src/app/AppRoutes';
import { SessionProvider } from '../../src/auth/SessionContext';
import type {
  ChatMessage,
  QueuedSong,
  RoomDetail,
} from '../../src/features/rooms/api';

// These flows click through the whole room page; with the glass stylesheets loaded
// (css: true) jsdom needs more than the default 5 s on a slow machine.
vi.setConfig({ testTimeout: 20_000 });

vi.mock('../../src/features/rooms/songRequestSearch', () => ({
  searchRequestSongs: vi.fn().mockResolvedValue([
    { id: 10, title: 'Test Song' },
  ]),
}));

const me = { id: 7, username: 'listener' };
const host = { id: 1, username: 'host-user' };
const guest = { id: 9, username: 'guest' };
const song = { id: 10, title: 'Test Song' };

const room: RoomDetail = {
  id: 42,
  name: 'Listening Room',
  host,
  participant_count: 3,
  capacity: 10,
  current_song: null,
  is_private: false,
  auto_approve: true,
  invite_token: null,
  created_at: '2026-12-16T12:00:00Z',
  participants: [host, me, guest].map((user) => ({
    user,
    joined_at: '2026-12-16T12:00:00Z',
  })),
};

const hostRoom: RoomDetail = { ...room, host: me };

const request: ChatMessage = {
  id: 101,
  kind: 'request',
  author: guest,
  text: '',
  song,
  request_status: 'pending',
  created_at: '2026-12-16T12:01:00Z',
};

const queueItem: QueuedSong = {
  id: 1,
  song,
  requested_by: guest,
  added_at: '2026-12-16T12:02:00Z',
};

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

  constructor() {
    MockWebSocket.instances.push(this);

    queueMicrotask(() => {
      if (this.readyState === MockWebSocket.OPEN) {
        this.onopen?.();
      }
    });
  }

  emit(type: string, payload: Record<string, unknown> = {}) {
    act(() => {
      this.onmessage?.(
        new MessageEvent('message', {
          data: JSON.stringify({ type, payload }),
        }),
      );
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
      .filter((message: { type: string }) => message.type === type);
  }
}

const fetchMock = vi.fn<typeof fetch>();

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

async function inRoom(
  detail: RoomDetail = room,
  messages: ChatMessage[] = [],
  queue: QueuedSong[] = [],
  pendingSongRequests: ChatMessage[] = messages.filter(
    (message) => message.kind === 'request' && message.request_status === 'pending',
  ),
) {
  fetchMock.mockResolvedValueOnce(
    new Response(JSON.stringify(detail), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    }),
  );

  render(
    <SessionProvider
      initialValue={{
        status: 'authenticated',
        role: 'listener',
        userId: '7',
      }}
    >
      <MemoryRouter initialEntries={['/rooms/42']}>
        <AppRoutes />
      </MemoryRouter>
    </SessionProvider>,
  );

  await waitFor(() => {
    expect(MockWebSocket.instances.length).toBeGreaterThan(0);
  });

  await waitFor(() => {
    expect(
      screen.getByText('Room connection: connected'),
    ).toBeInTheDocument();
  });

  const socket = MockWebSocket.instances[0];

  socket.emit('room.snapshot', {
    ...detail,
    recent_messages: messages,
    pending_song_requests: pendingSongRequests,
    queue,
  });

  return socket;
}

async function openPanel() {
  // Participants see "Request a song"; the host sees "Requests".
  fireEvent.click(
    await screen.findByRole('button', {
      name: /^(Request a song|Requests)( \(\d+\))?$/,
    }),
  );

  return screen.getByRole('region', { name: 'Song requests' });
}

const queuePanel = () =>
  screen.getByRole('region', { name: 'Room queue' });

async function submitSong() {
  const panel = await openPanel();

  fireEvent.change(within(panel).getByRole('searchbox'), {
    target: { value: 'Test' },
  });

  fireEvent.click(within(panel).getByRole('button', { name: 'Search' }));

  fireEvent.click(
    await within(panel).findByRole('button', {
      name: 'Request Test Song',
    }),
  );

  return panel;
}

describe('Song requests WebSocket integration (WBS-9.7)', () => {
  it('sends a request and waits for backend confirmation', async () => {
    const socket = await inRoom();
    const panel = await submitSong();

    expect(socket.sent('song_request.create')).toEqual([
      {
        type: 'song_request.create',
        payload: { song_id: song.id },
      },
    ]);

    expect(within(panel).getByText('Processing...')).toBeInTheDocument();

    // Another participant's request must not confirm our own request.
    socket.emit('chat.message', { message: request });

    expect(within(panel).getByText('Processing...')).toBeInTheDocument();

    socket.emit('chat.message', {
      message: { ...request, id: 102, author: me },
    });

    await screen.findByRole('button', {
      name: 'Request a song (2)',
    });

    const reopened = await openPanel();

    expect(reopened).toHaveTextContent('Requested by listener');
    expect(within(reopened).getByRole('link', { name: 'listener' }))
      .toHaveAttribute('href', '/users/7');

    expect(within(reopened).queryByRole('button', { name: 'Approve' }))
      .not.toBeInTheDocument();
  });

  it('allows the host to approve a request and updates the queue', async () => {
    const socket = await inRoom(hostRoom, [request]);
    const panel = await openPanel();

    fireEvent.click(within(panel).getByRole('button', { name: 'Approve' }));

    expect(socket.sent('song_request.approve')).toEqual([
      {
        type: 'song_request.approve',
        payload: { request_id: request.id },
      },
    ]);

    socket.emit('song_request.updated', {
      message: { ...request, request_status: 'queued' },
    });

    socket.emit('queue.changed', { queue: [queueItem] });

    expect(await within(panel).findByText('Queued')).toBeInTheDocument();

    expect(within(queuePanel()).getByRole('link', { name: 'Test Song' })).toBeInTheDocument();

    expect(within(panel).queryByRole('button', { name: 'Approve' }))
      .not.toBeInTheDocument();
  });

  it('lets the host approve a request from its chat card', async () => {
    const socket = await inRoom(hostRoom, [request]);
    const chat = screen.getByRole('log', { name: 'Room chat' });

    fireEvent.click(within(chat).getByRole('button', { name: 'Approve Test Song' }));
    expect(socket.sent('song_request.approve')).toEqual([
      { type: 'song_request.approve', payload: { request_id: request.id } },
    ]);
    expect(within(chat).getByText('Updating...')).toBeInTheDocument();

    socket.emit('song_request.updated', {
      message: { ...request, request_status: 'queued' },
    });
    expect(await within(chat).findByText('Added to queue')).toBeInTheDocument();
    expect(within(chat).queryByRole('button', { name: 'Approve Test Song' }))
      .not.toBeInTheDocument();
  });

  it('lets the host reject a request from its chat card', async () => {
    const socket = await inRoom(hostRoom, [request]);
    const chat = screen.getByRole('log', { name: 'Room chat' });

    fireEvent.click(within(chat).getByRole('button', { name: 'Reject Test Song' }));
    expect(socket.sent('song_request.reject')).toEqual([
      { type: 'song_request.reject', payload: { request_id: request.id } },
    ]);
  });

  it('shows no approve buttons in the chat to other participants', async () => {
    await inRoom(undefined, [request]);
    const chat = screen.getByRole('log', { name: 'Room chat' });

    expect(within(chat).getByText('Waiting for host')).toBeInTheDocument();
    expect(within(chat).queryByRole('button', { name: /^(Approve|Reject) / }))
      .not.toBeInTheDocument();
  });

  it('lets the host add a song straight to the queue instead of requesting it', async () => {
    const socket = await inRoom(hostRoom);
    expect(screen.queryByRole('button', { name: /Request a song/ })).not.toBeInTheDocument();
    const panel = await openPanel();

    fireEvent.change(within(panel).getByRole('searchbox'), { target: { value: 'Test' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Search' }));
    fireEvent.click(await within(panel).findByRole('button', { name: 'Add Test Song to queue' }));

    expect(socket.sent('queue.add')).toEqual([
      { type: 'queue.add', payload: { song_id: song.id } },
    ]);
    expect(socket.sent('song_request.create')).toEqual([]);

    socket.emit('queue.changed', {
      queue: [{ ...queueItem, requested_by: hostRoom.host }],
    });
    const queued = await within(queuePanel()).findByRole('listitem');
    expect(queued).toHaveTextContent('Test Song');
    expect(queued).toHaveTextContent('added by listener');
    expect(within(queuePanel()).getByRole('link', { name: 'Test Song' }))
      .toHaveAttribute('href', `/tracks/${song.id}`);
    // The popup stays open on the same results, ready for the next song.
    expect(await within(panel).findByText('Added Test Song to the queue.')).toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Song requests' })).toBeInTheDocument();
    expect(within(panel).getByRole('searchbox')).toHaveValue('Test');
    expect(within(panel).getByRole('button', { name: 'Add Test Song to queue' })).toBeEnabled();
  });

  it('tells the host why a song could not be added to the queue', async () => {
    const socket = await inRoom(hostRoom);
    const panel = await openPanel();

    fireEvent.change(within(panel).getByRole('searchbox'), { target: { value: 'Test' } });
    fireEvent.click(within(panel).getByRole('button', { name: 'Search' }));
    fireEvent.click(await within(panel).findByRole('button', { name: 'Add Test Song to queue' }));

    socket.emit('error', {
      code: 'song_unavailable',
      message: "This song can't be added to the queue.",
      action: 'queue.add',
    });
    expect(await within(panel).findByText("This song can't be added to the queue."))
      .toBeInTheDocument();
  });

  it('allows the host to reject a request without adding it to the queue', async () => {
    const socket = await inRoom(hostRoom, [request]);
    const panel = await openPanel();

    fireEvent.click(within(panel).getByRole('button', { name: 'Reject' }));

    expect(socket.sent('song_request.reject')).toEqual([
      {
        type: 'song_request.reject',
        payload: { request_id: request.id },
      },
    ]);

    socket.emit('song_request.updated', {
      message: { ...request, request_status: 'rejected' },
    });

    expect(await within(panel).findByText('Rejected')).toBeInTheDocument();

    expect(within(queuePanel()).getByText('No songs queued yet.'))
      .toBeInTheDocument();
  });

  it('does not expose host controls to listeners', async () => {
    await inRoom(room, [request]);
    const panel = await openPanel();

    expect(within(panel).getByText('Pending')).toBeInTheDocument();

    expect(within(panel).queryByRole('button', { name: 'Approve' }))
      .not.toBeInTheDocument();

    expect(within(panel).queryByRole('button', { name: 'Reject' }))
      .not.toBeInTheDocument();
  });

  it.each([
    ['already_requested', 'You already requested this song.'],
    ['slow_down', 'You are sending messages too fast.'],
  ])('displays backend error %s without closing the panel', async (code, message) => {
    const socket = await inRoom();
    const panel = await submitSong();

    socket.emit('error', {
      code,
      message,
      action: 'song_request.create',
    });

    expect(await within(panel).findByRole('alert'))
      .toHaveTextContent(message);

    expect(within(panel).getByRole('button', { name: 'Request Test Song' }))
      .toBeEnabled();

    expect(within(panel).getByText('No requests yet.'))
      .toBeInTheDocument();
  });

  it('allows song requests after reconnecting without a chat echo', async () => {
    const socket = await inRoom();
    const input = screen.getByLabelText('Message');

    fireEvent.change(input, {
      target: { value: 'Unconfirmed chat message' },
    });

    const form = input.closest('form');
    if (!form) throw new Error('Chat form not found');
    fireEvent.submit(form);

    expect(socket.sent('chat.send')).toHaveLength(1);

    // Disconnect without receiving the chat echo.
    socket.serverClose(1006);

    await waitFor(() => {
      expect(MockWebSocket.instances).toHaveLength(2);
    }, { timeout: 3000 });

    await screen.findByText('Room connection: connected');

    const reconnected = MockWebSocket.instances[1];
    reconnected.emit('room.snapshot', {
      ...room,
      recent_messages: [],
      pending_song_requests: [],
      queue: [],
    });

    expect(within(screen.getByRole('log', { name: 'Room chat' }))
      .queryByText('Unconfirmed chat message'))
      .not.toBeInTheDocument();

    await submitSong();

    expect(reconnected.sent('song_request.create')).toEqual([
      {
        type: 'song_request.create',
        payload: { song_id: song.id },
      },
    ]);

    reconnected.emit('chat.message', {
      message: { ...request, id: 102, author: me },
    });

    await screen.findByRole('button', {
      name: 'Request a song (1)',
    });
  });

  it('does not reject a pending approval for an unrelated room error', async () => {
    const socket = await inRoom(hostRoom, [request]);
    const panel = await openPanel();

    fireEvent.click(within(panel).getByRole('button', {
      name: 'Approve',
    }));

    await act(async () => {
      socket.emit('error', {
        code: 'not_found',
        message: 'No such participant.',
        action: 'room.kick',
      });
    });

    expect(within(panel).queryByRole('alert'))
      .not.toBeInTheDocument();

    socket.emit('song_request.updated', {
      message: { ...request, request_status: 'queued' },
    });

    expect(await within(panel).findByText('Queued'))
      .toBeInTheDocument();
  });

  it('routes chat errors independently of pending song requests', async () => {
    const socket = await inRoom();
    const panel = await submitSong();
    const input = screen.getByLabelText('Message');

    fireEvent.change(input, {
      target: { value: 'Chat during request' },
    });

    const form = input.closest('form');
    if (!form) throw new Error('Chat form not found');
    fireEvent.submit(form);

    expect(socket.sent('chat.send')).toHaveLength(1);

    await act(async () => {
      socket.emit('error', {
        code: 'slow_down',
        message: 'You are sending messages too fast.',
        action: 'chat.send',
      });
    });

    expect(screen.getByLabelText('Chat notice'))
      .toHaveTextContent('You are sending messages too fast.');

    expect(within(panel).getByText('Processing...'))
      .toBeInTheDocument();

    expect(within(panel).queryByRole('alert'))
      .not.toBeInTheDocument();

    socket.emit('chat.message', {
      message: { ...request, id: 102, author: me },
    });

    await screen.findByRole('button', {
      name: 'Request a song (1)',
    });
  });

  it('restores the authoritative queue after reconnecting', async () => {
    const socket = await inRoom(room, [], [queueItem]);

    expect(within(queuePanel()).getByRole('link', { name: 'Test Song' })).toBeInTheDocument();

    socket.serverClose(1006);

    await waitFor(() => {
      expect(MockWebSocket.instances).toHaveLength(2);
    }, { timeout: 3000 });

    await waitFor(() => {
      expect(screen.getByText('Room connection: connected'))
        .toBeInTheDocument();
    });

    const reconnected = MockWebSocket.instances[1];

    reconnected.emit('room.snapshot', {
      ...room,
      recent_messages: [],
      queue: [],
    });

    expect(within(queuePanel()).getByText('No songs queued yet.'))
      .toBeInTheDocument();

    expect(within(queuePanel()).queryByRole('link', { name: 'Test Song' })).not.toBeInTheDocument();
  });

  it('restores pending requests outside recent chat without duplicates', async () => {
    const olderRequest: ChatMessage = {
      ...request,
      id: 99,
      song: { id: 11, title: 'Earlier Song' },
    };

    const socket = await inRoom(
      hostRoom, [request], [], [olderRequest, request],
    );
    const panel = await openPanel();

    expect(within(panel).getByText('Earlier Song')).toBeInTheDocument();
    expect(within(panel).getAllByRole('button', { name: 'Approve' }))
      .toHaveLength(2);

    socket.emit('song_request.updated', {
      message: { ...olderRequest, request_status: 'rejected' },
    });

    expect(await within(panel).findByText('Rejected')).toBeInTheDocument();
    expect(within(panel).getAllByRole('button', { name: 'Approve' }))
      .toHaveLength(1);
  });

  it('replaces stale pending requests with the authoritative reconnect snapshot', async () => {
    const socket = await inRoom(hostRoom, [request]);
    await openPanel();

    const olderRequest: ChatMessage = {
      ...request,
      id: 99,
      song: { id: 11, title: 'Earlier Song' },
    };

    socket.serverClose(1006);

    await waitFor(() => {
      expect(MockWebSocket.instances).toHaveLength(2);
    }, { timeout: 3000 });

    await waitFor(() => {
      expect(screen.getByText('Room connection: connected'))
        .toBeInTheDocument();
    });

    MockWebSocket.instances[1].emit('room.snapshot', {
      ...hostRoom,
      recent_messages: [{
        ...request,
        id: 200,
        kind: 'text',
        text: 'Recent chat message',
        song: null,
        request_status: null,
      }],
      pending_song_requests: [olderRequest],
      queue: [],
    });

    const panel = screen.getByRole('region', { name: 'Song requests' });

    expect(await within(panel).findByText('Earlier Song')).toBeInTheDocument();
    expect(within(panel).queryByText('Test Song')).not.toBeInTheDocument();
    expect(within(panel).getAllByRole('button', { name: 'Approve' }))
      .toHaveLength(1);
  });

  it('requests a liked song from the library', async () => {
    const socket = await inRoom();
    const panel = await openPanel();

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      count: 1, next: null, previous: null,
      results: [{ ...song, is_published: true }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));

    fireEvent.click(within(panel).getByRole('button', { name: 'Your library' }));
    fireEvent.click(await within(panel).findByRole('button', { name: 'Request Test Song' }));

    expect(socket.sent('song_request.create')).toEqual([{
      type: 'song_request.create',
      payload: { song_id: song.id },
    }]);
    socket.emit('chat.message', {
      message: { ...request, id: 102, author: me },
    });
    await screen.findByRole('button', { name: 'Request a song (1)' });
  });

  it('selects playable songs from a playlist in the library', async () => {
    const socket = await inRoom();
    const panel = await openPanel();

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      count: 0, next: null, previous: null, results: [],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    fireEvent.click(within(panel).getByRole('button', { name: 'Your library' }));
    await within(panel).findByText('No playable songs here.');

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      count: 1, next: null, previous: null,
      results: [{ id: 3, name: 'My Test Playlist', item_count: 2 }],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    fireEvent.click(within(panel).getByRole('button', { name: 'My playlists' }));

    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({
      id: 3, name: 'My Test Playlist',
      items: [
        { id: 1, position: 1, is_playable: true, song },
        { id: 2, position: 2, is_playable: false, song: { id: 11, title: 'Unavailable Song' } },
      ],
    }), { status: 200, headers: { 'Content-Type': 'application/json' } }));
    fireEvent.click(await within(panel).findByRole('button', { name: 'Open My Test Playlist' }));

    expect(await within(panel).findByRole('button', { name: 'Request Test Song' }))
      .toBeEnabled();
    expect(within(panel).queryByRole('button', { name: 'Request Unavailable Song' }))
      .not.toBeInTheDocument();

    fireEvent.click(within(panel).getByRole('button', { name: 'Request Test Song' }));
    expect(socket.sent('song_request.create')).toEqual([{
      type: 'song_request.create',
      payload: { song_id: song.id },
    }]);
    socket.emit('chat.message', {
      message: { ...request, id: 102, author: me },
    });
    await screen.findByRole('button', { name: 'Request a song (1)' });
  });

  it('handles a disconnect while waiting for song request confirmation', async () => {
    const socket = await inRoom();
    const panel = await submitSong();

    socket.serverClose(1006);

    expect(await within(panel).findByRole('alert'))
      .toHaveTextContent('Room connection is unavailable.');

    expect(within(panel).getByRole('button', { name: 'Request Test Song' }))
      .toBeDisabled();
  });
});

// Room audio has its own tests (useRoomMedia.test.ts); keep it off the network here.
vi.mock('../../src/features/rooms/useRoomMedia', () => ({
  useRoomMedia: () => ({ status: 'idle', state: null, blocked: false, startAudio: () => {} }),
}));

describe('Reordering the room queue (host)', () => {
  const second: QueuedSong = {
    id: 2,
    song: { id: 11, title: 'Other Song' },
    requested_by: guest,
    added_at: '2026-12-16T12:03:00Z',
  };

  it('lets the host move songs up and down', async () => {
    const socket = await inRoom(hostRoom, [], [queueItem, second]);
    const queue = queuePanel();

    expect(within(queue).getByRole('button', { name: 'Move Test Song up' })).toBeDisabled();
    expect(within(queue).getByRole('button', { name: 'Move Other Song down' })).toBeDisabled();

    fireEvent.click(within(queue).getByRole('button', { name: 'Move Other Song up' }));
    expect(socket.sent('queue.move')).toEqual([
      { type: 'queue.move', payload: { item_id: 2, to: 0 } },
    ]);

    socket.emit('queue.changed', { queue: [second, queueItem] });
    const rows = within(queuePanel()).getAllByRole('listitem');
    expect(rows[0]).toHaveTextContent('Other Song');
    expect(rows[1]).toHaveTextContent('Test Song');

    fireEvent.click(within(queuePanel()).getByRole('button', { name: 'Move Other Song down' }));
    expect(socket.sent('queue.move')[1]).toEqual(
      { type: 'queue.move', payload: { item_id: 2, to: 1 } },
    );
  });

  it('shows no move or remove buttons to other participants', async () => {
    await inRoom(room, [], [queueItem, second]);
    expect(within(queuePanel()).queryByRole('button', { name: /^(Move|Remove) / }))
      .not.toBeInTheDocument();
  });

  it('lets the host take a song out of the queue', async () => {
    const socket = await inRoom(hostRoom, [], [queueItem, second]);
    fireEvent.click(
      within(queuePanel()).getByRole('button', { name: 'Remove Test Song from the queue' }),
    );
    expect(socket.sent('queue.remove')).toEqual([
      { type: 'queue.remove', payload: { item_id: queueItem.id } },
    ]);

    socket.emit('queue.changed', { queue: [second] });
    const rows = within(queuePanel()).getAllByRole('listitem');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toHaveTextContent('Other Song');
    // One song left: no reordering, but it can still be removed.
    expect(within(queuePanel()).queryByRole('button', { name: /^Move / })).not.toBeInTheDocument();
    expect(within(queuePanel()).getByRole('button', { name: 'Remove Other Song from the queue' }))
      .toBeEnabled();
  });
});
