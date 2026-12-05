// Owner: B (Lara Doğan). Room UI integration tests (WBS-9.2).

import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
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
      user: host,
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
      user: currentUser,
      joined_at: '2026-12-05T10:01:00Z',
    },
  ],
};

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
  vi.stubGlobal('fetch', fetchMock);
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
          user: currentUser,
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

    const button = screen.getByRole('button', {
      name: 'Create room',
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

    expect(
      screen.getByText('host-user'),
    ).toBeInTheDocument();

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
