// Owner: D (Kağan Temur). Optional room description (WBS-9.1, FR-26).
// Written before the code (test-first).

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppRoutes } from '../../src/app/AppRoutes';
import { SessionProvider } from '../../src/auth/SessionContext';
import type { RoomDetail } from '../../src/features/rooms/api';

const host = { id: 1, username: 'host-user' };

const room: RoomDetail = {
  id: 42,
  name: 'Late Night Sessions',
  description: 'Lo-fi to study to',
  host,
  participant_count: 1,
  capacity: 10,
  current_song: null,
  is_private: false,
  auto_approve: true,
  invite_token: null,
  created_at: '2026-12-05T10:00:00Z',
  participants: [{ user: host, joined_at: '2026-12-05T10:00:00Z' }],
};

const fetchMock = vi.fn<typeof fetch>();

class QuietSocket {
  static readonly OPEN = 1;
  readyState = 1;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  send = vi.fn();
  close = vi.fn();
}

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

async function openDialog() {
  fetchMock.mockResolvedValueOnce(json([]));
  openAt('/rooms');
  await screen.findByText('No active rooms. Create one to get started.');
  fireEvent.click(screen.getByRole('button', { name: 'New room' }));
  return screen.getByRole('dialog', { name: 'Create a room' });
}

function sentBody(call: number) {
  const [, init] = fetchMock.mock.calls[call];
  return JSON.parse(String(init?.body));
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('WebSocket', QuietSocket);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Create a room: description', () => {
  it('has an optional description box with a 200-character limit and counter', async () => {
    const dialog = await openDialog();
    const box = within(dialog).getByRole('textbox', { name: 'Description (optional)' });
    expect(box).toHaveAttribute('maxLength', '200');
    expect(within(dialog).getByText('0/200')).toBeInTheDocument();

    fireEvent.change(box, { target: { value: 'chill' } });
    expect(within(dialog).getByText('5/200')).toBeInTheDocument();
  });

  it('sends the description, trimmed', async () => {
    const dialog = await openDialog();
    fetchMock.mockResolvedValueOnce(json({ ...room, media: null }, 201));
    fetchMock.mockResolvedValue(json(room));
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Room name' }), {
      target: { value: 'Late Night Sessions' },
    });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Description (optional)' }), {
      target: { value: '  Lo-fi to study to  ' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(sentBody(1)).toMatchObject({ name: 'Late Night Sessions', description: 'Lo-fi to study to' });
  });

  it('leaves the description out when the box is empty (the server stores it as empty)', async () => {
    const dialog = await openDialog();
    fetchMock.mockResolvedValueOnce(json({ ...room, description: '', media: null }, 201));
    fetchMock.mockResolvedValue(json({ ...room, description: '' }));
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Room name' }), {
      target: { value: 'Friday' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(2));
    expect(sentBody(1)).not.toHaveProperty('description');
  });
});

describe('Showing the description', () => {
  it('room page shows it under the title', async () => {
    fetchMock.mockResolvedValueOnce(json(room));
    openAt('/rooms/42');
    await screen.findByRole('heading', { name: 'Late Night Sessions', level: 1 });
    expect(screen.getByText('Lo-fi to study to')).toHaveClass('room-description');
  });

  it('room page shows nothing extra when there is no description', async () => {
    fetchMock.mockResolvedValueOnce(json({ ...room, description: '' }));
    const { container } = openAt('/rooms/42');
    await screen.findByRole('heading', { name: 'Late Night Sessions', level: 1 });
    expect(container.querySelector('.room-description')).toBeNull();
  });

  it('room list cards show it', async () => {
    fetchMock.mockResolvedValueOnce(json([room]));
    openAt('/rooms');
    const card = (await screen.findByText('Late Night Sessions')).closest('article')!;
    expect(within(card).getByText('Lo-fi to study to')).toHaveClass('room-description');
  });
});

// Room audio has its own tests (useRoomMedia.test.ts); keep it off the network here.
vi.mock('../../src/features/rooms/useRoomMedia', () => ({
  useRoomMedia: () => ({ status: 'idle', state: null, blocked: false, startAudio: () => {} }),
}));
