// Owner: D (Kağan Temur). Friends' live listening page (WBS-10.3, FR-59).
// Written before the code (test-first). Data: GET /api/me/friends/ with
// `now_playing` (backend: apps/profiles/live_status.py).

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppRoutes } from '../../src/app/AppRoutes';
import { SessionProvider } from '../../src/auth/SessionContext';

const band = { id: 12, username: 'band', display_name: 'The Band', avatar_url: null, role: 'musician' };
const song = (id: number, title: string) => ({
  id, title, artist: band, album: null, cover: null, duration_seconds: 200,
});

function friend(id: number, name: string, nowPlaying: unknown) {
  return {
    id,
    username: name.toLowerCase(),
    display_name: name,
    avatar_url: null,
    role: 'listener',
    is_following: true,
    now_playing: nowPlaying,
  };
}

const inPublicRoom = friend(1, 'Ayse', {
  song: song(3, 'Blue Hour'),
  room: { visibility: 'public', id: 42, name: 'Indie Friday' },
});
const inPrivateRoom = friend(2, 'Mert', { song: song(4, 'Night Shift'), room: { visibility: 'private' } });
const alone = friend(3, 'Deniz', { song: song(5, 'Slow Down'), room: null });
const quiet = friend(4, 'Ece', null); // not listening, or hides it

function page(results: unknown[], next: string | null = null) {
  return { count: results.length, next, previous: null, results };
}

const fetchMock = vi.fn<typeof fetch>();

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function Where() {
  return <output aria-label="location">{useLocation().pathname}</output>;
}

function openAt(path: string) {
  return render(
    <SessionProvider initialValue={{ status: 'authenticated', role: 'listener', userId: '7' }}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
        <Routes><Route path="*" element={<Where />} /></Routes>
      </MemoryRouter>
    </SessionProvider>,
  );
}

function friendsCalls() {
  return fetchMock.mock.calls.filter(([url]) => String(url).includes('/me/friends/'));
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Friends listening now', () => {
  it('is linked from the sidebar', async () => {
    fetchMock.mockResolvedValue(json(page([])));
    openAt('/');
    const nav = screen.getByRole('navigation', { name: 'Primary navigation' });
    expect(within(nav).getByRole('link', { name: 'Friends' })).toHaveAttribute('href', '/friends');
  });

  it('shows only friends who are listening now', async () => {
    fetchMock.mockResolvedValueOnce(json(page([inPublicRoom, quiet, alone, inPrivateRoom])));
    openAt('/friends');

    expect(await screen.findByRole('heading', { name: 'Friends listening now', level: 1 }))
      .toBeInTheDocument();
    const list = await screen.findByRole('list', { name: 'Friends listening now' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((row) => within(row).getByRole('link', { name: /Ayse|Mert|Deniz|Ece/ }).textContent))
      .toEqual(['Ayse@ayse', 'Deniz@deniz', 'Mert@mert']);
    expect(screen.queryByText('Ece')).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/me\/friends\/\?page=1$/),
      expect.objectContaining({ method: 'GET' }),
    );
  });

  it('a friend in a public room: song, room and a Join button to that room', async () => {
    fetchMock.mockResolvedValueOnce(json(page([inPublicRoom])));
    openAt('/friends');
    const row = (await screen.findByRole('link', { name: /Ayse/ })).closest('li')!;

    expect(within(row).getByRole('link', { name: 'Blue Hour' })).toHaveAttribute('href', '/tracks/3');
    expect(within(row).getByRole('link', { name: 'The Band' }))
      .toHaveAttribute('href', '/musicians/12');
    expect(within(row).getByText('In Indie Friday')).toBeInTheDocument();
    expect(within(row).getByRole('link', { name: /Ayse/ })).toHaveAttribute('href', '/users/1');

    const join = within(row).getByRole('link', { name: 'Join Indie Friday' });
    expect(join).toHaveAttribute('href', '/rooms/42');
    expect(join).toHaveClass('playlist-button', 'playlist-button-primary');
  });

  it('a friend in a private room: no room name and no Join button', async () => {
    fetchMock.mockResolvedValueOnce(json(page([inPrivateRoom])));
    openAt('/friends');
    const row = (await screen.findByRole('link', { name: /Mert/ })).closest('li')!;
    expect(within(row).getByText('Night Shift')).toBeInTheDocument();
    expect(within(row).getByText('In a private room')).toBeInTheDocument();
    expect(within(row).queryByRole('link', { name: /Join/ })).not.toBeInTheDocument();
  });

  it('a friend listening alone: no Join button', async () => {
    fetchMock.mockResolvedValueOnce(json(page([alone])));
    openAt('/friends');
    const row = (await screen.findByRole('link', { name: /Deniz/ })).closest('li')!;
    expect(within(row).getByText('Slow Down')).toBeInTheDocument();
    expect(within(row).getByText('Listening alone')).toBeInTheDocument();
    expect(within(row).queryByRole('link', { name: /Join/ })).not.toBeInTheDocument();
  });

  it('pressing Join opens the room page', async () => {
    fetchMock
      .mockResolvedValueOnce(json(page([inPublicRoom])))
      .mockReturnValue(new Promise(() => {})); // the room page keeps loading
    openAt('/friends');
    fireEvent.click(await screen.findByRole('link', { name: 'Join Indie Friday' }));
    expect(screen.getByLabelText('location')).toHaveTextContent('/rooms/42');
  });

  it('says so when no friend is listening', async () => {
    fetchMock.mockResolvedValueOnce(json(page([quiet])));
    openAt('/friends');
    expect(await screen.findByText('None of your friends are listening right now.'))
      .toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Friends listening now' })).not.toBeInTheDocument();
  });

  it('shows an error and can try again', async () => {
    fetchMock
      .mockResolvedValueOnce(json({ error: { code: 'server_error', message: 'Server error' } }, 500))
      .mockResolvedValueOnce(json(page([alone])));
    openAt('/friends');
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: /Deniz/ })).toBeInTheDocument();
  });

  it('refresh button reloads the list', async () => {
    fetchMock
      .mockResolvedValueOnce(json(page([])))
      .mockResolvedValueOnce(json(page([alone])));
    openAt('/friends');
    await screen.findByText('None of your friends are listening right now.');
    const refresh = screen.getByRole('button', { name: 'Refresh' });
    expect(refresh).toHaveClass('round-button');
    expect(refresh).toHaveAttribute('data-tooltip', 'Refresh');
    fireEvent.click(refresh);
    expect(await screen.findByRole('link', { name: /Deniz/ })).toBeInTheDocument();
  });

  it('loads more friends when there is another page', async () => {
    fetchMock
      .mockResolvedValueOnce(json(page([alone], 'http://testserver/api/me/friends/?page=2')))
      .mockResolvedValueOnce(json(page([inPublicRoom])));
    openAt('/friends');
    await screen.findByRole('link', { name: /Deniz/ });
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(await screen.findByRole('link', { name: /Ayse/ })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /Deniz/ })).toBeInTheDocument();
    expect(friendsCalls()[1][0]).toMatch(/\/me\/friends\/\?page=2$/);
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  });

  it('refreshes by itself every 30 seconds', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchMock
      .mockResolvedValueOnce(json(page([])))
      .mockResolvedValueOnce(json(page([alone])));
    openAt('/friends');
    await screen.findByText('None of your friends are listening right now.');
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });
    await waitFor(() => expect(friendsCalls()).toHaveLength(2));
    expect(await screen.findByRole('link', { name: /Deniz/ })).toBeInTheDocument();
  });
});
