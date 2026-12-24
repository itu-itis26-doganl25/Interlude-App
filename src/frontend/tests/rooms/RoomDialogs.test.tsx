// Owner: D (Kağan Temur). Create-room pop-up and room page buttons.
// Written before the code (test-first). The pop-up matches "Create a playlist".

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppRoutes } from '../../src/app/AppRoutes';
import { SessionProvider } from '../../src/auth/SessionContext';
import type { RoomDetail } from '../../src/features/rooms/api';

const me = { id: 7, username: 'listener' };
const host = { id: 1, username: 'host-user' };

const room: RoomDetail = {
  id: 42,
  name: 'Late Night Sessions',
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

const myRoom: RoomDetail = {
  ...room,
  host: me,
  participants: [{ user: me, joined_at: room.created_at }],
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

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('WebSocket', QuietSocket);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Create-room pop-up', () => {
  it('is closed until "New room" is pressed', async () => {
    fetchMock.mockResolvedValueOnce(json([]));
    openAt('/rooms');
    await screen.findByText('No active rooms. Create one to get started.');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.queryByRole('textbox', { name: 'Room name' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'New room' })).toHaveAttribute('data-tooltip', 'New room');
  });

  it('opens with the name field focused', async () => {
    const dialog = await openDialog();
    expect(within(dialog).getByRole('textbox', { name: 'Room name' })).toHaveFocus();
    expect(within(dialog).getByRole('button', { name: 'Create' })).toBeDisabled();
  });

  it('does not summon the phone keyboard automatically and escapes page clipping', async () => {
    vi.stubGlobal('innerWidth', 390);
    const dialog = await openDialog();
    expect(dialog).toHaveClass('playlist-dialog-compact');
    expect(dialog.parentElement?.parentElement).toBe(document.body);
    expect(within(dialog).getByRole('button', { name: 'Close' })).toHaveFocus();
    expect(within(dialog).getByRole('textbox', { name: 'Room name' })).not.toHaveFocus();
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Room name' }), { target: { value: 'Mobile room' } });
    expect(within(dialog).getByRole('button', { name: 'Create' })).toBeEnabled();
  });

  it('shows the approval option only for private rooms', async () => {
    const dialog = await openDialog();
    expect(within(dialog).queryByRole('checkbox', { name: 'Auto-approve join requests' }))
      .not.toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('checkbox', { name: 'Private room' }));
    expect(within(dialog).getByRole('checkbox', { name: 'Auto-approve join requests' })).toBeChecked();
  });

  it.each([
    ['Escape', (dialog: HTMLElement) => fireEvent.keyDown(dialog, { key: 'Escape' })],
    ['Cancel', (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: 'Cancel' }))],
    ['×', (dialog: HTMLElement) => fireEvent.click(within(dialog).getByRole('button', { name: 'Close' }))],
  ])('closes with %s and gives focus back to "New room"', async (_, close) => {
    const dialog = await openDialog();
    close(dialog);
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'New room' })).toHaveFocus();
    expect(fetchMock).toHaveBeenCalledTimes(1); // only the room list
  });

  it('keeps the typed name and shows the error when creating fails', async () => {
    const dialog = await openDialog();
    fetchMock.mockResolvedValueOnce(
      json({ error: { code: 'invalid', message: 'Room name is too long.' } }, 400),
    );
    const input = within(dialog).getByRole('textbox', { name: 'Room name' });
    fireEvent.change(input, { target: { value: 'Friday' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Room name is too long.');
    expect(input).toHaveValue('Friday');
    expect(within(dialog).getByRole('button', { name: 'Create' })).toBeEnabled();
  });

  it('shows that it is working and cannot be sent twice', async () => {
    const dialog = await openDialog();
    fetchMock.mockReturnValueOnce(new Promise(() => {})); // never answers
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Room name' }), {
      target: { value: 'Friday' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));
    expect(await within(dialog).findByRole('button', { name: 'Creating...' })).toBeDisabled();
  });
});

describe('Room page buttons', () => {
  it('room list refresh is an icon button with an explanation', async () => {
    fetchMock.mockResolvedValueOnce(json([])).mockResolvedValueOnce(json([room]));
    openAt('/rooms');
    await screen.findByText('No active rooms. Create one to get started.');
    const refresh = screen.getByRole('button', { name: 'Refresh rooms' });
    expect(refresh).toHaveAttribute('data-tooltip', 'Refresh rooms');
    expect(refresh).toHaveClass('round-button');
    fireEvent.click(refresh);
    expect(await screen.findByText(room.name)).toBeInTheDocument();
  });

  it('host sees round Refresh and Leave buttons, and labels that are not buttons', async () => {
    fetchMock.mockResolvedValueOnce(json(myRoom));
    openAt('/rooms/42');
    const leave = await screen.findByRole('button', { name: 'Leave room' });
    expect(leave).toHaveClass('round-button', 'round-button-danger');
    expect(leave).toHaveAttribute('data-tooltip', 'Leave room');

    const refresh = screen.getByRole('button', { name: 'Refresh room' });
    expect(refresh).toHaveClass('round-button');
    expect(refresh).toHaveAttribute('data-tooltip', 'Refresh room');

    for (const label of ['You are the host', 'Public room']) {
      const tag = screen.getByText(label);
      expect(tag.closest('button')).toBeNull();
      expect(tag).toHaveClass('room-label');
    }
  });

  it('join is the page\'s main button', async () => {
    fetchMock.mockResolvedValueOnce(json(room));
    openAt('/rooms/42');
    expect(await screen.findByRole('button', { name: 'Join room' }))
      .toHaveClass('playlist-button', 'playlist-button-primary');
  });

  it('back to rooms is a round back button', async () => {
    fetchMock.mockResolvedValueOnce(json(room));
    openAt('/rooms/42');
    const back = await screen.findByRole('link', { name: 'Back to rooms' });
    expect(back).toHaveAttribute('href', '/rooms');
    expect(back).toHaveClass('round-button');
  });
});

// Room audio has its own tests (useRoomMedia.test.ts); keep it off the network here.
vi.mock('../../src/features/rooms/useRoomMedia', () => ({
  useRoomMedia: () => ({ status: 'idle', state: null, blocked: false, startAudio: () => {} }),
}));
