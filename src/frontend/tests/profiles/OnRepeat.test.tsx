// "On repeat" moved from the home page to your own profile, with 30 songs instead of 5.

import { render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { OnRepeat } from '../../src/features/profiles/OnRepeat';
import { PlayerProvider } from '../../src/features/player/PlayerProvider';

const fetchMock = vi.fn<typeof fetch>();

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

function stats(count: number) {
  return {
    range: { name: '30d', start: '2026-11-21', end: '2026-12-20', tz: 'Europe/Istanbul' },
    plays: count, listening_seconds: 0, top_artists: [], top_albums: [], top_genres: [],
    top_songs: Array.from({ length: count }, (_, index) => ({
      song: { id: index + 1, title: `Song ${index + 1}`, artist: { id: 2, username: 'nova' }, cover: null },
      plays: 40 - index,
    })),
  };
}

function renderOnRepeat() {
  return render(
    <MemoryRouter>
      <PlayerProvider resolveStream={async () => 'blob:song'}>
        <OnRepeat />
      </PlayerProvider>
    </MemoryRouter>,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('On repeat on your profile', () => {
  it('asks for your top 30 songs of the last 30 days and lists them in order', async () => {
    fetchMock.mockResolvedValue(json(stats(30)));
    renderOnRepeat();

    const list = await screen.findByRole('list', { name: 'On repeat' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(30);
    expect(within(list).getAllByRole('link')[0]).toHaveTextContent('Song 1');
    expect(fetchMock).toHaveBeenCalledWith('/api/analytics/my-stats/?range=30d&top=30', expect.anything());
    expect(screen.getByRole('link', { name: 'Your stats' })).toHaveAttribute('href', '/stats');
  });

  it('stays hidden with no plays or when the stats cannot load', async () => {
    fetchMock.mockResolvedValueOnce(json(stats(0)));
    const { unmount } = renderOnRepeat();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole('heading', { name: 'On repeat' })).not.toBeInTheDocument();
    unmount();

    fetchMock.mockResolvedValueOnce(json({ error: { code: 'server_error', message: 'Down' } }, 500));
    renderOnRepeat();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByRole('heading', { name: 'On repeat' })).not.toBeInTheDocument();
  });
});
