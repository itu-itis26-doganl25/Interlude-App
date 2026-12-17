// WBS-13.1 (FR-37, FR-38): the musician dashboard page.

import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { analyticsRoutes } from '../../src/features/analytics/routes';
import type { DashboardStats, StudioFigures } from '../../src/features/analytics/api';

const DATES = {
  '7d': { start: '2026-12-10', end: '2026-12-16' },
  '30d': { start: '2026-11-17', end: '2026-12-16' },
  '90d': { start: '2026-09-18', end: '2026-12-16' },
};

function figures(name: keyof typeof DATES, extra: Partial<StudioFigures> = {}): StudioFigures {
  const same = { value: 0, previous: 0 };
  return {
    range: { name, ...DATES[name], previous_start: '', previous_end: '', tz: 'Europe/Istanbul' },
    plays: { value: 1284, previous: 1200 },
    unique_listeners: { value: 40, previous: 45 },
    listening_seconds: same,
    completion_rate: { value: 60, previous: 50 },
    skip_rate: { value: 20.3, previous: 30.9 },
    room_plays: same,
    solo_plays: same,
    likes: { value: 5, previous: 5 },
    new_followers: { value: 3, previous: 0 },
    ...extra,
  };
}

function stats(extra: Partial<DashboardStats> = {}): DashboardStats {
  const tracks = [
    { song_id: 1, title: 'Alpha', plays: 1280, skips: 12, completions: 1270, likes: 4 },
    { song_id: 2, title: 'Beta', plays: 4, skips: 1, completions: 4, likes: 1 },
    { song_id: 3, title: 'Silent', plays: 0, skips: 0, completions: 0, likes: 0 },
  ];
  return {
    range: { start: '', end: '', interval: 'day', tz: 'Europe/Istanbul' },
    total_plays: 1284,
    total_likes: 5,
    tracks,
    top_tracks: tracks.slice(0, 2),
    plays_over_time: [
      { period: '2026-12-14', plays: 10 },
      { period: '2026-12-15', plays: 1 },
      { period: '2026-12-16', plays: 1273 },
    ],
    ...extra,
  };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

function mockApi(options: { figures?: Partial<StudioFigures>; stats?: Partial<DashboardStats> } = {}) {
  const mock = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://test');
    return url.pathname === '/api/analytics/studio/'
      ? json(figures(url.searchParams.get('range') as keyof typeof DATES, options.figures))
      : json(stats(options.stats));
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

function Location() {
  return <div data-testid="search">{useLocation().search}</div>;
}

function open(path = '/dashboard') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>{analyticsRoutes}</Routes>
      <Location />
    </MemoryRouter>,
  );
}

const card = (label: string) => within(screen.getByText(label, { selector: 'dt' }).parentElement!);
const pressed = () => screen.getByRole('button', { pressed: true });

afterEach(() => vi.unstubAllGlobals());

describe('musician dashboard (WBS-13.1)', () => {
  it('shows the figures with the change from the period before', async () => {
    mockApi();
    open();

    await screen.findByText('1,284');
    expect(card('Plays').getByText(/\+84/)).toHaveClass('metric-change-good');
    expect(card('Unique listeners').getByText(/−5/)).toHaveClass('metric-change-bad');
    expect(card('Likes').getByText('No change')).toBeInTheDocument();
    expect(card('New followers').getByText(/\+3/)).toBeInTheDocument();
    // A lower skip rate is an improvement; the difference is rounded to one decimal.
    expect(card('Skip rate').getByText('20.3%')).toBeInTheDocument();
    expect(card('Skip rate').getByText(/−10.6 pts/)).toHaveClass('metric-change-good');
  });

  it('shows a dash, and no change, when a rate is unknown', async () => {
    mockApi({ figures: { skip_rate: { value: null, previous: 12 } } });
    open();

    await screen.findByText('1,284');
    expect(card('Skip rate').getByText('–')).toBeInTheDocument();
    expect(card('Skip rate').queryByText(/pts|No change/)).not.toBeInTheDocument();
  });

  it('asks for the track figures of the same days as the range', async () => {
    const mock = mockApi();
    open();

    await screen.findByText('1,284');
    expect(mock.mock.calls.map(([url]) => url)).toEqual([
      '/api/analytics/studio/?range=30d',
      '/api/analytics/dashboard/?start=2026-11-17&end=2026-12-16',
    ]);
  });

  it('reloads everything for another range and keeps it in the URL', async () => {
    const mock = mockApi();
    open();
    await screen.findByText('1,284');

    fireEvent.click(screen.getByRole('button', { name: 'Last 7 days' }));

    await waitFor(() => expect(mock).toHaveBeenLastCalledWith(
      '/api/analytics/dashboard/?start=2026-12-10&end=2026-12-16', expect.anything(),
    ));
    expect(pressed()).toHaveAccessibleName('Last 7 days');
    expect(screen.getByTestId('search')).toHaveTextContent('?range=7d');
    expect(await screen.findByText(/Dec 10 – Dec 16, compared with the 7 days before/)).toBeInTheDocument();
  });

  it('opens with the range of the URL and ignores an unknown one', async () => {
    mockApi();
    const { unmount } = open('/dashboard?range=90d');
    expect(pressed()).toHaveAccessibleName('Last 90 days');
    await screen.findByText('1,284');
    unmount();

    open('/dashboard?range=1y');
    expect(pressed()).toHaveAccessibleName('Last 30 days');
    await screen.findByText('1,284');
  });

  it('ranks the tracks that were played and links to them', async () => {
    mockApi();
    open();

    const table = (await screen.findByRole('columnheader', { name: 'Track' })).closest('table')!;
    const rows = within(table).getAllByRole('row').slice(1)
      .map((row) => [...row.children].map((cell) => cell.textContent));
    expect(rows).toEqual([
      ['1', 'Alpha', '1,280', '4', '12'],
      ['2', 'Beta', '4', '1', '1'],
      ['–', 'Silent', '0', '0', '0'],
    ]);
    expect(within(table).getByRole('link', { name: 'Alpha' })).toHaveAttribute('href', '/tracks/1');
  });

  it('reads the chart with the keyboard', async () => {
    mockApi();
    open();
    const chart = await screen.findByRole('slider', { name: 'Plays per day' });
    expect(chart).toHaveAttribute('aria-valuetext', 'Dec 16: 1,273 plays');

    fireEvent.focus(chart);
    fireEvent.keyDown(chart, { key: 'ArrowLeft' });
    expect(chart).toHaveAttribute('aria-valuetext', 'Dec 15: 1 play');
    fireEvent.keyDown(chart, { key: 'Home' });
    fireEvent.keyDown(chart, { key: 'ArrowLeft' }); // stays on the first day
    expect(within(chart).getByText('10 plays')).toBeInTheDocument();

    fireEvent.blur(chart);
    expect(within(chart).queryByText('10 plays')).not.toBeInTheDocument();
  });

  it('draws a flat line when nothing was played', async () => {
    mockApi({ stats: { plays_over_time: [
      { period: '2026-12-15', plays: 0 }, { period: '2026-12-16', plays: 0 },
    ] } });
    const { container } = open();

    await screen.findByRole('slider', { name: 'Plays per day' });
    expect(container.querySelector('.plays-chart-line')).toHaveAttribute('d', 'M0,100 L100,100');
  });

  it('offers the upload page when the musician has no songs', async () => {
    mockApi({ stats: { tracks: [], top_tracks: [] } });
    open();

    expect(await screen.findByRole('link', { name: 'Upload a song' })).toHaveAttribute('href', '/studio/upload');
  });

  it('shows the error and loads again on request', async () => {
    vi.stubGlobal('fetch', vi.fn(async () =>
      json({ error: { code: 'server_error', message: 'Statistics are unavailable.' } }, 500)));
    open();
    expect(await screen.findByRole('alert')).toHaveTextContent('Statistics are unavailable.');

    mockApi();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('1,284')).toBeInTheDocument();
  });
});
