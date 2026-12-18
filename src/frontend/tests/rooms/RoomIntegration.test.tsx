// Owner: B (Lara Doğan). Room UI integration tests (WBS-9.2).

import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
  within,
} from '@testing-library/react';

import { MemoryRouter } from 'react-router-dom';

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { AppRoutes } from '../../src/app/AppRoutes';
import { useRoomSocket } from '../../src/features/rooms/useRoomSocket';
import { SessionProvider } from '../../src/auth/SessionContext';

import type {
  Room,
  RoomDetail,
} from '../../src/features/rooms/api';

const host = {
  id: 1,
  username: 'host-user',
};

const currentUser = {
  id: 7,
  username: 'listener',
};

const room: Room = {
  id: 42,
  name: 'Late Night Sessions',
  host,
  participant_count: 1,
  capacity: 10,
  current_song: {
    id: 12,
    title: 'Midnight',
  },
  is_private: false,
  auto_approve: true,
  invite_token: null,
  created_at: '2026-12-05T10:00:00Z',
};

const detail: RoomDetail = {
  ...room,
  participants: [
    {
      user: { ...host, avatar_url: null },
      joined_at: '2026-12-05T10:00:00Z',
    },
  ],
};

const joinedRoom: RoomDetail = {
  ...detail,
  participant_count: 2,
  participants: [
    ...detail.participants,
    {
      user: { ...currentUser, avatar_url: null },
      joined_at: '2026-12-05T10:01:00Z',
    },
  ],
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

  constructor(public readonly url: string) {
    MockWebSocket.instances.push(this);

    queueMicrotask(() => {
      if (this.readyState === MockWebSocket.OPEN) {
        this.onopen?.();
      }
    });
  }

  emit(type: string, payload: Record<string, unknown> = {}) {
    this.onmessage?.(new MessageEvent('message', {
      data: JSON.stringify({ type, payload }),
    }));
  }

  serverClose(code: number) {
    this.readyState = MockWebSocket.CLOSED;
    this.onclose?.(new CloseEvent('close', { code }));
  }
}

const fetchMock = vi.fn<typeof fetch>();

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json',
    },
  });
}

function openAt(path: string) {
  return render(
    <SessionProvider
      initialValue={{
        status: 'authenticated',
        role: 'listener',
        userId: '7',
      }}
    >
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </SessionProvider>,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  MockWebSocket.instances = [];
  vi.stubGlobal('fetch', (...args: Parameters<typeof fetch>) => {
    const [input] = args;
    const url = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url;

    // Artwork lookups must not consume room API mock responses.
    const segments = url.split('?')[0].split('/').filter(Boolean);
    const [section, resource, id] = segments.slice(-3);

    if (section === 'catalogue' && resource === 'songs' && /^[0-9]+$/.test(id ?? '')) {
      return Promise.resolve(json({ cover: null, album: null }));
    }

    return fetchMock(...args);
  });
  vi.stubGlobal('WebSocket', MockWebSocket);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Room UI integration (WBS-9.2)', () => {
  it('loads and displays active rooms', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        count: 1,
        next: null,
        previous: null,
        results: [room],
      }),
    );

    openAt('/rooms');

    expect(
      screen.getByRole('heading', {
        name: 'Listening rooms',
        level: 1,
      }),
    ).toBeInTheDocument();

    expect(
      await screen.findByText(room.name),
    ).toBeInTheDocument();

    expect(
      screen.getByText('Hosted by host-user'),
    ).toBeInTheDocument();

    expect(
      screen.getByText('1/10 participants'),
    ).toBeInTheDocument();

    expect(
      screen.getByText('Now playing: Midnight'),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('link', { name: 'View room' }),
    ).toHaveAttribute('href', '/rooms/42');

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/rooms\/\?page=1$/),
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('displays an empty room list', async () => {
    fetchMock.mockResolvedValueOnce(json([]));

    openAt('/rooms');

    expect(
      await screen.findByText(
        'No active rooms. Create one to get started.',
      ),
    ).toBeInTheDocument();
  });

  it('handles a failed room request and allows retry', async () => {
    fetchMock
      .mockResolvedValueOnce(
        json({ detail: 'Service unavailable' }, 503),
      )
      .mockResolvedValueOnce(json([room]));

    openAt('/rooms');

    expect(
      await screen.findByRole('alert'),
    ).toHaveTextContent('Service unavailable');

    fireEvent.click(
      screen.getByRole('button', { name: 'Try again' }),
    );

    expect(
      await screen.findByText(room.name),
    ).toBeInTheDocument();
  });

  it('creates a room and navigates to its detail page', async () => {
    const createdRoom = {
      ...detail,
      name: 'New room',
      host: currentUser,
      participants: [
        {
          user: { ...currentUser, avatar_url: null },
          joined_at: '2026-12-05T10:00:00Z',
        },
      ],
    };

    fetchMock
      .mockResolvedValueOnce(json([]))
      .mockResolvedValueOnce(
        json({ ...createdRoom, media: null }, 201),
      )
      .mockResolvedValueOnce(json(createdRoom));

    openAt('/rooms');

    await screen.findByText(
      'No active rooms. Create one to get started.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'New room' }));

    const button = screen.getByRole('button', {
      name: 'Create',
    });

    expect(button).toBeDisabled();

    fireEvent.change(screen.getByRole('textbox', {
      name: 'Room name',
    }), {
      target: { value: 'New room' },
    });

    fireEvent.click(button);

    expect(
      await screen.findByRole('heading', {
        name: 'New room',
        level: 1,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByText('You are the host'),
    ).toBeInTheDocument();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/rooms\/$/),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ name: 'New room' }),
      }),
    );
  });

  it('displays room details and participants', async () => {
    fetchMock.mockResolvedValueOnce(json(detail));

    openAt('/rooms/42');

    expect(
      await screen.findByRole('heading', {
        name: room.name,
        level: 1,
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByRole('heading', {
        name: 'Participants',
      }),
    ).toBeInTheDocument();

    // The host's name links to their profile, in the header and the list.
    expect(
      within(screen.getByRole('list', { name: 'Participants' }))
        .getByRole('link', { name: 'host-user' }),
    ).toHaveAttribute('href', '/users/1');

    expect(
      screen.getByText('Host'),
    ).toBeInTheDocument();

    expect(
      screen.getByText('Midnight'),
    ).toBeInTheDocument();
  });

  it('joins a room and updates the participant list', async () => {
    fetchMock
      .mockResolvedValueOnce(json(detail))
      .mockResolvedValueOnce(
        json({ ...joinedRoom, media: null }),
      );

    openAt('/rooms/42');

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Join room',
      }),
    );

    expect(
      await screen.findByRole('button', {
        name: 'Leave room',
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByText('listener'),
    ).toBeInTheDocument();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/rooms\/42\/join\/$/),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('leaves a room and returns to the room list', async () => {
    fetchMock
      .mockResolvedValueOnce(json(joinedRoom))
      .mockResolvedValueOnce(
        new Response(null, { status: 204 }),
      )
      .mockResolvedValueOnce(json([room]));

    openAt('/rooms/42');

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Leave room',
      }),
    );

    expect(
      await screen.findByRole('heading', {
        name: 'Listening rooms',
        level: 1,
      }),
    ).toBeInTheDocument();

    await waitFor(() => {
      expect(fetchMock).toHaveBeenCalledWith(
        expect.stringMatching(/\/rooms\/42\/leave\/$/),
        expect.objectContaining({ method: 'POST' }),
      );
    });
  });

  it('disables joining when the room is full', async () => {
    fetchMock.mockResolvedValueOnce(
      json({
        ...detail,
        participant_count: 10,
      }),
    );

    openAt('/rooms/42');

    expect(
      await screen.findByRole('button', {
        name: 'Room is full',
      }),
    ).toBeDisabled();
  });

  it('handles unavailable rooms', async () => {
    fetchMock.mockResolvedValueOnce(
      json({ detail: 'Room not found' }, 404),
    );

    openAt('/rooms/42');

    expect(
      await screen.findByRole('heading', {
        name: 'Room unavailable',
      }),
    ).toBeInTheDocument();
  });

  it('rejects invalid room identifiers without an API call', () => {
    openAt('/rooms/invalid-id');

    expect(
      screen.getByRole('heading', {
        name: 'Room not found',
      }),
    ).toBeInTheDocument();

    expect(fetchMock).not.toHaveBeenCalled();
  });
});

// Room access integration tests (WBS-9.4).

const privateRoom: RoomDetail = {
  ...detail,
  is_private: true,
  auto_approve: false,
};

const hostedPrivateRoom: RoomDetail = {
  ...privateRoom,
  host: currentUser,
  participants: [{
    user: { ...currentUser, avatar_url: null },
    joined_at: room.created_at,
  }],
};

const joinRequest = {
  id: 81,
  user: {
    id: 19,
    username: 'waiting-listener',
  },
  created_at: room.created_at,
};

async function activeSocket(): Promise<MockWebSocket> {
  await waitFor(() => {
    expect(MockWebSocket.instances.length).toBeGreaterThan(0);
    expect(
      screen.getByText('Room connection: connected'),
    ).toBeInTheDocument();
  });

  return MockWebSocket.instances[
    MockWebSocket.instances.length - 1
  ];
}

async function requestPrivateJoin() {
  fetchMock
    .mockResolvedValueOnce(json(privateRoom))
    .mockResolvedValueOnce(
      json({ status: 'pending', request_id: 81 }, 202),
    );

  openAt('/rooms/42?invite=test-invite');

  fireEvent.click(
    await screen.findByRole('button', { name: 'Join room' }),
  );

  await screen.findByRole('heading', {
    name: 'Waiting for approval',
  });

  return activeSocket();
}

describe('Room access integration (WBS-9.4)', () => {
  it('searches public rooms using the backend query', async () => {
    fetchMock
      .mockResolvedValueOnce(json([room]))
      .mockResolvedValueOnce(json([]));

    openAt('/rooms');
    await screen.findByText(room.name);

    fireEvent.change(
      screen.getByRole('searchbox', { name: 'Search rooms' }),
      { target: { value: 'Jazz' } },
    );

    const searchForm = screen.getByRole('searchbox', {
      name: 'Search rooms',
    }).closest('form');

    expect(searchForm).not.toBeNull();
    fireEvent.submit(searchForm!);

    expect(await screen.findByText(
      'No public rooms match your search.',
    )).toBeInTheDocument();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/rooms\/\?page=1&search=Jazz$/),
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('creates a private room requiring host approval', async () => {
    fetchMock
      .mockResolvedValueOnce(json([]))
      .mockResolvedValueOnce(json({
        ...hostedPrivateRoom,
        media: null,
      }, 201))
      .mockResolvedValueOnce(json(hostedPrivateRoom));

    openAt('/rooms');

    await screen.findByText(
      'No active rooms. Create one to get started.',
    );

    fireEvent.click(screen.getByRole('button', { name: 'New room' }));

    fireEvent.change(
      screen.getByRole('textbox', { name: 'Room name' }),
      { target: { value: room.name } },
    );

    fireEvent.click(
      screen.getByRole('checkbox', { name: 'Private room' }),
    );

    fireEvent.click(
      screen.getByRole('checkbox', {
        name: 'Auto-approve join requests',
      }),
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Create' }),
    );

    expect(await screen.findByText(
      'You are the host',
    )).toBeInTheDocument();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/rooms\/$/),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({
          name: room.name,
          is_private: true,
          auto_approve: false,
        }),
      }),
    );
  });

  it('waits for approval and joins on the room snapshot', async () => {
    const socket = await requestPrivateJoin();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/rooms\/42\/\?invite=test-invite$/),
      expect.objectContaining({ method: 'GET' }),
    );

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/rooms\/42\/join\/$/),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ invite: 'test-invite' }),
      }),
    );

    expect(socket.url).toMatch(/\/ws\/rooms\/42\/$/);

    expect(screen.queryByRole('heading', {
      name: 'Participants',
    })).not.toBeInTheDocument();

    act(() => {
      socket.emit('join_request.pending', { request_id: 81 });
      socket.emit('join_request.approved', { request_id: 81 });
      socket.emit('room.snapshot', {
        ...joinedRoom,
        is_private: true,
        auto_approve: false,
      });
    });

    expect(await screen.findByRole('button', {
      name: 'Leave room',
    })).toBeInTheDocument();

    expect(screen.queryByRole('heading', {
      name: 'Waiting for approval',
    })).not.toBeInTheDocument();

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('allows the waiting user to cancel a join request', async () => {
    await requestPrivateJoin();

    fetchMock.mockResolvedValueOnce(
      new Response(null, { status: 204 }),
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Cancel request' }),
    );

    expect(await screen.findByRole('button', {
      name: 'Join room',
    })).toBeEnabled();

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/rooms\/42\/join\/$/),
      expect.objectContaining({ method: 'DELETE' }),
    );
  });

  it('handles a declined join request', async () => {
    const socket = await requestPrivateJoin();

    act(() => {
      socket.emit('join_request.declined', { request_id: 81 });
      socket.serverClose(4403);
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Your join request was declined.',
    );

    expect(screen.queryByRole('heading', {
      name: 'Waiting for approval',
    })).not.toBeInTheDocument();
  });

  it.each(['approve', 'decline'] as const)(
    'allows the host to %s a join request',
    async (decision) => {
      fetchMock.mockResolvedValueOnce(json(hostedPrivateRoom));

      openAt('/rooms/42');
      const socket = await activeSocket();

      act(() => {
        socket.emit('room.snapshot', {
          ...hostedPrivateRoom,
          pending_requests: [joinRequest],
        });
      });

      expect(await screen.findByText(
        joinRequest.user.username,
      )).toBeInTheDocument();

      const buttonName = decision === 'approve'
        ? 'Approve'
        : 'Decline';

      fireEvent.click(
        screen.getByRole('button', { name: buttonName }),
      );

      expect(socket.send).toHaveBeenCalledWith(
        JSON.stringify({
          type: `join_request.${decision}`,
          payload: { request_id: joinRequest.id },
        }),
      );

      act(() => {
        socket.emit('join_request.resolved', {
          request_id: joinRequest.id,
          outcome: decision === 'approve'
            ? 'approved'
            : 'declined',
        });
      });

      await waitFor(() => {
        expect(screen.queryByText(
          joinRequest.user.username,
        )).not.toBeInTheDocument();
      });
    },
  );

  it('keeps a request visible when approval fails due to capacity', async () => {
    fetchMock.mockResolvedValueOnce(json(hostedPrivateRoom));

    openAt('/rooms/42');
    const socket = await activeSocket();

    act(() => {
      socket.emit('join_request.created', {
        request: joinRequest,
      });
    });

    fireEvent.click(
      await screen.findByRole('button', { name: 'Approve' }),
    );

    act(() => {
      socket.emit('error', {
        code: 'room_full',
        message: 'Room is full',
      });
    });

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This room is full.',
    );

    expect(screen.getByText(
      joinRequest.user.username,
    )).toBeInTheDocument();
  });

  it('handles the stable room_private API error code', async () => {
    fetchMock.mockResolvedValueOnce(json({
      error: {
        code: 'room_private',
        message: 'Access denied',
      },
    }, 404));

    openAt('/rooms/42');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This room is private. Ask the host for an invite link.',
    );
  });

  it('handles capacity conflicts returned by the join API', async () => {
    fetchMock
      .mockResolvedValueOnce(json(detail))
      .mockResolvedValueOnce(json({
        error: {
          code: 'room_full',
          message: 'Capacity conflict',
        },
      }, 409));

    openAt('/rooms/42');

    fireEvent.click(
      await screen.findByRole('button', { name: 'Join room' }),
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'This room is full.',
    );
  });
});

describe('Room WebSocket lifecycle (WBS-9.4)', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  async function openHook() {
    const onMessage = vi.fn();
    const onClose = vi.fn();

    const hook = renderHook(() => useRoomSocket({
      roomId: '42',
      enabled: true,
      onMessage,
      onClose,
    }));

    await act(async () => {
      await Promise.resolve();
    });

    expect(hook.result.current.status).toBe('connected');

    return {
      ...hook,
      socket: MockWebSocket.instances[0],
      onMessage,
      onClose,
    };
  }

  it('sends heartbeat every 25 seconds and stops on unmount', async () => {
    const { socket, unmount } = await openHook();

    act(() => {
      vi.advanceTimersByTime(25_000);
    });

    expect(socket.send).toHaveBeenCalledWith(
      JSON.stringify({
        type: 'ping',
        payload: {},
      }),
    );

    unmount();

    expect(socket.close).toHaveBeenCalled();

    act(() => {
      vi.advanceTimersByTime(25_000);
    });

    expect(socket.send).toHaveBeenCalledTimes(1);
  });

  it('reconnects after an unexpected network disconnection', async () => {
    const { socket, result, onClose } = await openHook();

    act(() => {
      socket.serverClose(1006);
    });

    expect(result.current.status).toBe('reconnecting');
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      vi.advanceTimersByTime(1000);
    });

    expect(MockWebSocket.instances).toHaveLength(2);
    expect(result.current.status).toBe('connected');
  });

  it.each([4401, 4403, 4404])(
    'does not reconnect after terminal close code %i',
    async (code) => {
      const { socket, result, onClose } = await openHook();

      act(() => {
        socket.serverClose(code);
      });

      expect(result.current.status).toBe('closed');
      expect(onClose).toHaveBeenCalledWith(code);

      act(() => {
        vi.advanceTimersByTime(60_000);
      });

      expect(MockWebSocket.instances).toHaveLength(1);

      expect(
        result.current.send('ping'),
      ).toBe(false);
    },
  );

  it('ignores malformed messages and accepts valid events', async () => {
    const { socket, onMessage } = await openHook();

    act(() => {
      socket.onmessage?.(new MessageEvent('message', {
        data: 'invalid json',
      }));

      socket.onmessage?.(new MessageEvent('message', {
        data: JSON.stringify({
          type: 'invalid',
          payload: null,
        }),
      }));

      socket.onmessage?.(new MessageEvent('message', {
        data: JSON.stringify({
          payload: {},
        }),
      }));
    });

    expect(onMessage).not.toHaveBeenCalled();

    act(() => {
      socket.emit('pong');
    });

    expect(onMessage).toHaveBeenCalledWith({
      type: 'pong',
      payload: {},
    });
  });
});

describe('Room invitation links (WBS-9.5)', () => {
  const invitedRoom = {
    ...hostedPrivateRoom,
    invite_token: 'original-token',
  };

  it('shows the invitation link to the private room host', async () => {
    fetchMock.mockResolvedValueOnce(json(invitedRoom));

    openAt('/rooms/42');

    const input = await screen.findByRole('textbox', {
      name: 'Invite link',
    });

    expect(input).toHaveValue(
      `${window.location.origin}/rooms/42?invite=original-token`,
    );
  });

  it('does not show invitation controls in public rooms', async () => {
    fetchMock.mockResolvedValueOnce(json({
      ...hostedPrivateRoom,
      is_private: false,
      invite_token: null,
    }));

    openAt('/rooms/42');

    await screen.findByText('You are the host');

    expect(screen.queryByRole('button', {
      name: 'Copy invite link',
    })).not.toBeInTheDocument();
  });

  it('does not show invitation controls to non-host users', async () => {
    fetchMock.mockResolvedValueOnce(json({
      ...joinedRoom,
      is_private: true,
      invite_token: null,
    }));

    openAt('/rooms/42');

    await screen.findByRole('button', { name: 'Leave room' });

    expect(screen.queryByRole('button', {
      name: 'Regenerate invite link',
    })).not.toBeInTheDocument();
  });

  it('copies the full invitation link', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    const descriptor = Object.getOwnPropertyDescriptor(
      navigator, 'clipboard',
    );

    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText },
    });

    try {
      fetchMock.mockResolvedValueOnce(json(invitedRoom));

      openAt('/rooms/42');

      fireEvent.click(await screen.findByRole('button', {
        name: 'Copy invite link',
      }));

      expect(writeText).toHaveBeenCalledWith(
        `${window.location.origin}/rooms/42?invite=original-token`,
      );

      expect(await screen.findByText(
        'Invite link copied.',
      )).toBeInTheDocument();
    } finally {
      if (descriptor) {
        Object.defineProperty(navigator, 'clipboard', descriptor);
      } else {
        Reflect.deleteProperty(navigator, 'clipboard');
      }
    }
  });

  it('regenerates the invitation link', async () => {
    fetchMock
      .mockResolvedValueOnce(json(invitedRoom))
      .mockResolvedValueOnce(json({
        invite_token: 'new-token',
      }));

    openAt('/rooms/42');

    fireEvent.click(await screen.findByRole('button', {
      name: 'Regenerate invite link',
    }));

    expect(await screen.findByText(
      'New invite link generated.',
    )).toBeInTheDocument();

    expect(screen.getByRole('textbox', {
      name: 'Invite link',
    })).toHaveValue(
      `${window.location.origin}/rooms/42?invite=new-token`,
    );

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/rooms\/42\/invite-token\/$/),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('preserves the current link when regeneration fails', async () => {
    fetchMock
      .mockResolvedValueOnce(json(invitedRoom))
      .mockResolvedValueOnce(json({
        error: {
          code: 'not_host',
          message: 'Only the host can regenerate the invite.',
        },
      }, 403));

    openAt('/rooms/42');

    fireEvent.click(await screen.findByRole('button', {
      name: 'Regenerate invite link',
    }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Only the host can regenerate the invite.',
    );

    expect(screen.getByRole('textbox', {
      name: 'Invite link',
    })).toHaveValue(
      `${window.location.origin}/rooms/42?invite=original-token`,
    );
  });
});

// Room audio has its own tests (useRoomMedia.test.ts); keep it off the network here.
vi.mock('../../src/features/rooms/useRoomMedia', () => ({
  useRoomMedia: () => ({ status: 'idle', state: null, blocked: false, startAudio: () => {} }),
}));
