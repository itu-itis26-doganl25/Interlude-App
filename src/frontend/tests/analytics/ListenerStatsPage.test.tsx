// WBS-12.2: the "Your stats" page.

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../src/app/AppRoutes';
import { SessionProvider } from '../../src/auth/SessionContext';
import type { AccountRole } from '../../src/auth/SessionContext';
import type { ListenerStats } from '../../src/features/analytics/api';

const mert = { id: 3, username: 'mert' };

const STATS: ListenerStats = {
  range: { name: '30d', start: '2026-11-17', end: '2026-12-16', tz: 'Europe/Istanbul' },
  plays: 1042,
  listening_seconds: 3900,
  top_songs: [
    { song: { id: 1, title: 'Night Shift', artist: mert, cover: null }, plays: 9 },
    { song: { id: 2, title: 'Paper Boats', artist: mert, cover: null }, plays: 1 },
  ],
  top_artists: [{ artist: { ...mert, display_name: 'Mert Band' }, plays: 10 }],
  top_albums: [{ album: { id: 4, title: 'First EP', artist: mert, cover: null }, plays: 7 }],
  top_genres: [{ name: 'Indie', plays: 8 }],
};

const NOTHING: ListenerStats = {
  ...STATS, plays: 0, listening_seconds: 0, top_songs: [], top_artists: [], top_albums: [], top_genres: [],
};

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

/** Answers only the statistics call; the rest of the shell gets a 404. */
function mockStats(stats: ListenerStats) {
  const mock = vi.fn(async (input: string) => (
    String(input).startsWith('/api/analytics/my-stats/') ? json(stats) : json({}, 404)
  ));
  vi.stubGlobal('fetch', mock);
  return mock;
}

function open(role: AccountRole | null = 'listener') {
  return render(
    <SessionProvider initialValue={role ? { status: 'authenticated', role, userId: '7' } : { status: 'guest' }}>
      <MemoryRouter initialEntries={['/stats']}><AppRoutes /></MemoryRouter>
    </SessionProvider>,
  );
}

const rows = (list: string) => within(screen.getByRole('list', { name: list }))
  .getAllByRole('listitem').map((row) => row.textContent);

afterEach(() => vi.unstubAllGlobals());

describe('Your stats (WBS-12.2)', () => {
  it('shows the totals and the four lists with links', async () => {
    mockStats(STATS);
    open();

    expect(await screen.findByText('1,042')).toBeInTheDocument();
    expect(screen.getByText('1 h 5 min')).toBeInTheDocument();
    expect(screen.getByText('Nov 17 – Dec 16')).toBeInTheDocument();
    expect(rows('Top songs')).toEqual(['Night Shiftmert9 plays', 'Paper Boatsmert1 play']);
    expect(rows('Top artists')).toEqual(['Mert Band10 plays']);
    expect(rows('Top albums')).toEqual(['First EPmert7 plays']);
    expect(rows('Top genres')).toEqual(['Indie8 plays']);
    expect(screen.getByRole('link', { name: 'Night Shift' })).toHaveAttribute('href', '/tracks/1');
    expect(screen.getByRole('link', { name: 'First EP' })).toHaveAttribute('href', '/albums/4');
    expect(within(screen.getByRole('list', { name: 'Top artists' })).getByRole('link'))
      .toHaveAttribute('href', '/musicians/3');
    expect(screen.getByRole('link', { name: 'Indie' })).toHaveAttribute('href', '/catalogue?genre=Indie');
  });

  it('falls back to the username when an artist has no display name', async () => {
    mockStats({ ...STATS, top_artists: [{ artist: { ...mert, display_name: '' }, plays: 10 }] });
    open();

    const artists = await screen.findByRole('list', { name: 'Top artists' });
    expect(within(artists).getByRole('link', { name: 'mert' })).toHaveAttribute('href', '/musicians/3');
  });

  it('loads the chosen range', async () => {
    const mock = mockStats(STATS);
    open();
    await screen.findByText('1,042');
    expect(mock).toHaveBeenCalledWith('/api/analytics/my-stats/?range=30d', expect.anything());

    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));

    await waitFor(() => expect(mock)
      .toHaveBeenCalledWith('/api/analytics/my-stats/?range=7d', expect.anything()));
  });

  it('points to the catalogue when nothing was played', async () => {
    mockStats(NOTHING);
    open();

    expect(await screen.findByRole('link', { name: 'Find something to play' })).toHaveAttribute('href', '/catalogue');
    expect(screen.getByText('0 min')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Top songs' })).not.toBeInTheDocument();
  });

  it('explains a list that stays empty', async () => {
    mockStats({ ...STATS, top_albums: [], top_genres: [] });
    open();

    expect(await screen.findByText('None of these plays are from an album.')).toBeInTheDocument();
    expect(screen.getByText('None of these songs have a genre.')).toBeInTheDocument();
  });

  it('shows the error and loads again on request', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      json({ error: { code: 'server_error', message: 'Statistics are unavailable.' } }, 500)));
    open();
    expect(await screen.findByText('Statistics are unavailable.')).toBeInTheDocument();

    mockStats(STATS);
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('1,042')).toBeInTheDocument();
  });

  it.each<AccountRole>(['listener', 'musician', 'admin'])('is in the menu and opens for a %s', async (role) => {
    mockStats(STATS);
    open(role);

    expect(screen.getByRole('heading', { name: 'Your stats', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Your stats' })).toHaveAttribute('href', '/stats');
    await screen.findByText('1,042');
  });

  it('asks a guest to sign in', () => {
    const mock = mockStats(STATS);
    open(null);

    expect(screen.queryByRole('heading', { name: 'Your stats' })).not.toBeInTheDocument();
    expect(mock).not.toHaveBeenCalledWith(expect.stringContaining('my-stats'), expect.anything());
  });
});
