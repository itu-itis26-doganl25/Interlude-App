import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { catalogueRoutes } from '../../src/features/catalogue/routes';
import type { Album, Song } from '../../src/features/catalogue/api';

import { CatalogueTestPlayer } from './CatalogueTestPlayer';
import { mockCatalogueAudio } from './mockCatalogueAudio';

const artist = { id: 9, username: 'radiohead' };

function song(id: number, title: string, extra: Partial<Song> = {}): Song {
  return {
    id, title, artist, album: null, album_title: null, track_number: null,
    genres: ['Rock'], cover: null, duration_seconds: 245, is_published: true,
    like_count: 0, is_liked: false, created_at: '2026-12-01T10:00:00Z', ...extra,
  };
}

const album: Album = {
  id: 3, title: 'OK Computer', artist, description: '', cover: null,
  release_date: '1997-05-21', song_count: 12, created_at: '2026-12-01T10:00:00Z',
};

function page<T>(results: T[], { count = results.length, next = null, previous = null }:
  { count?: number; next?: string | null; previous?: string | null } = {}) {
  return { count, next, previous, results };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json' },
  });
}

/** Answers the genre list itself; `songs`/`albums` answer the list requests. */
function mockApi({ songs, albums, genres = ['jazz', 'rock'] }: {
  songs?: (url: URL) => Response;
  albums?: (url: URL) => Response;
  genres?: string[];
}) {
  const mock = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://test');
    if (url.pathname === '/api/catalogue/songs/genres/') return json(genres);
    if (url.pathname === '/api/catalogue/songs/' && songs) return songs(url);
    if (url.pathname === '/api/catalogue/albums/' && albums) return albums(url);
    return json({ error: { code: 'not_found', message: 'Not found.' } }, 404);
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

/** The query string of every list request, e.g. "page=1&page_size=20&ordering=title". */
function listCalls(mock: ReturnType<typeof mockApi>, path: string) {
  return mock.mock.calls
    .map(([input]) => new URL(input, 'http://test'))
    .filter((url) => url.pathname === path);
}

function Location() {
  const location = useLocation();
  return <div data-testid="location">{location.pathname + location.search}</div>;
}

function openAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <CatalogueTestPlayer>
        <Routes>{catalogueRoutes}</Routes>
        <Routes>
          <Route path="*" element={<Location />} />
        </Routes>
      </CatalogueTestPlayer>
    </MemoryRouter>,
  );
}

const location = () => screen.getByTestId('location').textContent;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Catalogue page (WBS-7.2)', () => {
  it('lists songs with artist, album, genre and duration', async () => {
    mockApi({ songs: () => json(page([
      song(1, 'Airbag', { album: 3, album_title: 'OK Computer' }),
      song(2, 'Creep', { duration_seconds: 59 }),
    ])) });

    openAt('/catalogue');

    expect(screen.getByRole('heading', { name: 'Music catalogue', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Loading songs');

    const list = await screen.findByRole('list', { name: 'Songs' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows).toHaveLength(2);
    expect(within(rows[0]).getByRole('link', { name: 'Airbag' })).toHaveAttribute('href', '/tracks/1');
    expect(within(rows[0]).getByRole('link', { name: 'radiohead' })).toHaveAttribute('href', '/musicians/9');
    expect(within(rows[0]).getByRole('link', { name: 'OK Computer' })).toHaveAttribute('href', '/albums/3');
    expect(within(rows[0]).getByText('4:05')).toBeInTheDocument();
    expect(within(rows[1]).getByText('Single')).toBeInTheDocument();
    expect(within(rows[1]).getByText('0:59')).toBeInTheDocument();
    expect(screen.getByText('2 songs')).toBeInTheDocument();
  });

  it('asks for page 1 of 20 newest songs by default', async () => {
    const mock = mockApi({ songs: () => json(page([song(1, 'Airbag')])) });
    openAt('/catalogue');
    await screen.findByRole('list', { name: 'Songs' });

    const [call] = listCalls(mock, '/api/catalogue/songs/');
    expect(call.searchParams.get('page')).toBe('1');
    expect(call.searchParams.get('page_size')).toBe('20');
    expect(call.searchParams.get('ordering')).toBe('-created_at');
    expect(call.searchParams.has('search')).toBe(false);
    expect(call.searchParams.has('genre')).toBe(false);
  });

  it('filters by text, genre and sort, keeping them in the URL', async () => {
    const mock = mockApi({ songs: () => json(page([song(1, 'Airbag')])) });
    openAt('/catalogue?page=2');
    await screen.findByRole('list', { name: 'Songs' });

    // Typing filters by itself after a short pause, and goes back to page 1.
    fireEvent.change(screen.getByRole('searchbox', { name: 'Filter songs' }), { target: { value: '  air ' } });
    await waitFor(() => expect(location()).toBe('/catalogue?filter=air'));
    await screen.findByRole('list', { name: 'Songs' });

    fireEvent.change(await screen.findByRole('combobox', { name: 'Genre' }), { target: { value: 'jazz' } });
    fireEvent.change(screen.getByRole('combobox', { name: 'Sort by' }), { target: { value: 'title' } });
    await screen.findByRole('list', { name: 'Songs' });
    expect(location()).toBe('/catalogue?filter=air&genre=jazz&sort=title');

    const last = listCalls(mock, '/api/catalogue/songs/').at(-1)!;
    expect(last.searchParams.get('search')).toBe('air');
    expect(last.searchParams.get('genre')).toBe('jazz');
    expect(last.searchParams.get('ordering')).toBe('title');
    expect(last.searchParams.get('page')).toBe('1');
  });

  it('sorts songs by popularity (most played first)', async () => {
    const mock = mockApi({ songs: () => json(page([song(1, 'Airbag')])) });
    openAt('/catalogue');
    await screen.findByRole('list', { name: 'Songs' });

    const sort = screen.getByRole('combobox', { name: 'Sort by' });
    expect(within(sort).getAllByRole('option').map((option) => option.textContent))
      .toEqual(['Newest', 'Most popular', 'Title A–Z', 'Shuffle']);
    fireEvent.change(sort, { target: { value: '-play_count' } });

    await waitFor(() => expect(location()).toBe('/catalogue?sort=-play_count'));
    await waitFor(() => expect(listCalls(mock, '/api/catalogue/songs/').at(-1)!
      .searchParams.get('ordering')).toBe('-play_count'));
  });

  it('opens the songs of a genre when a song row genre is clicked', async () => {
    const mock = mockApi({ songs: () => json(page([song(1, 'Airbag', { genres: ['rock', 'jazz'] })])) });
    openAt('/catalogue?filter=air&page=2');
    const row = within(await screen.findByRole('list', { name: 'Songs' })).getByRole('listitem');

    expect(within(row).getByRole('link', { name: 'rock' })).toHaveAttribute('href', '/catalogue?genre=rock');
    fireEvent.click(within(row).getByRole('link', { name: 'jazz' }));

    // A fresh list of that genre: the old text filter and page are dropped.
    await waitFor(() => expect(location()).toBe('/catalogue?genre=jazz'));
    await waitFor(() => expect(screen.getByRole('combobox', { name: 'Genre' })).toHaveValue('jazz'));
    const last = listCalls(mock, '/api/catalogue/songs/').at(-1)!;
    expect(last.searchParams.get('genre')).toBe('jazz');
    expect(last.searchParams.has('search')).toBe(false);
    expect(last.searchParams.get('page')).toBe('1');
  });

  it('applies the filter at once on Enter and removes it when the box is cleared', async () => {
    const mock = mockApi({ songs: () => json(page([song(1, 'Airbag')])) });
    openAt('/catalogue');
    await screen.findByRole('list', { name: 'Songs' });
    const box = screen.getByRole('searchbox', { name: 'Filter songs' });

    fireEvent.change(box, { target: { value: 'reck' } });
    fireEvent.submit(box.closest('form')!);
    expect(location()).toBe('/catalogue?filter=reck');

    fireEvent.change(box, { target: { value: '' } });
    await waitFor(() => expect(location()).toBe('/catalogue'));
    await screen.findByRole('list', { name: 'Songs' });
    expect(listCalls(mock, '/api/catalogue/songs/').map((u) => u.searchParams.get('search')))
      .toEqual([null, 'reck', null]);
  });

  it('waits for a pause before filtering, so each keystroke is not a request', async () => {
    const mock = mockApi({ songs: () => json(page([song(1, 'Airbag')])) });
    openAt('/catalogue');
    await screen.findByRole('list', { name: 'Songs' });
    const box = screen.getByRole('searchbox', { name: 'Filter songs' });

    for (const value of ['r', 're', 'rec', 'reck']) fireEvent.change(box, { target: { value } });
    await waitFor(() => expect(location()).toBe('/catalogue?filter=reck'));
    await screen.findByRole('list', { name: 'Songs' });
    expect(listCalls(mock, '/api/catalogue/songs/').map((u) => u.searchParams.get('search')))
      .toEqual([null, 'reck']);
  });

  it('reads the filters from the URL when opened from a link', async () => {
    const mock = mockApi({ songs: () => json(page([song(1, 'Airbag')])) });
    // An old link with ?page= still opens, from the top: the list scrolls endlessly now.
    openAt('/catalogue?filter=air&genre=jazz&sort=title&page=3');
    await screen.findByRole('list', { name: 'Songs' });

    expect(screen.getByRole('searchbox', { name: 'Filter songs' })).toHaveValue('air');
    expect(screen.getByRole('combobox', { name: 'Sort by' })).toHaveValue('title');
    const [call] = listCalls(mock, '/api/catalogue/songs/');
    expect(Object.fromEntries(call.searchParams)).toMatchObject({
      search: 'air', genre: 'jazz', ordering: 'title', page: '1',
    });
  });

  it('ignores an unknown sort or a broken page number', async () => {
    const mock = mockApi({ songs: () => json(page([song(1, 'Airbag')])) });
    openAt('/catalogue?sort=password&page=-4');
    await screen.findByRole('list', { name: 'Songs' });

    const [call] = listCalls(mock, '/api/catalogue/songs/');
    expect(call.searchParams.get('ordering')).toBe('-created_at');
    expect(call.searchParams.get('page')).toBe('1');
  });

  it('loads more songs at the end of the list instead of pages', async () => {
    const mock = mockApi({ songs: (url) => {
      const n = Number(url.searchParams.get('page'));
      return json(page([song(n, `Song from request ${n}`)], {
        count: 45, next: n < 3 ? 'next' : null, previous: n > 1 ? 'prev' : null,
      }));
    } });
    openAt('/catalogue');

    expect(await screen.findByText('Song from request 1')).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Pages' })).not.toBeInTheDocument();

    // jsdom has no IntersectionObserver, so the fallback button does the scrolling's job.
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(await screen.findByText('Song from request 2')).toBeInTheDocument();
    expect(screen.getByText('Song from request 1')).toBeInTheDocument();
    expect(location()).toBe('/catalogue');

    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(await screen.findByText('Song from request 3')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
    expect(listCalls(mock, '/api/catalogue/songs/').map((u) => u.searchParams.get('page')))
      .toEqual(['1', '2', '3']);
  });

  it('keeps loading more after the sort changes while a page is still loading', async () => {
    // Page 2 of the first sort hangs until we let it finish.
    let finishOld: (response: Response) => void = () => {};
    const mock = mockApi({ songs: (url) => {
      const n = Number(url.searchParams.get('page'));
      const sort = url.searchParams.get('ordering');
      if (sort === '-created_at' && n === 2) {
        return new Promise<Response>((resolve) => { finishOld = resolve; }) as unknown as Response;
      }
      return json(page([song(n + (sort === 'title' ? 100 : 0), `${sort} song ${n}`)], {
        count: 45, next: n < 3 ? 'next' : null,
      }));
    } });
    openAt('/catalogue');
    await screen.findByText('-created_at song 1');
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    await waitFor(() => expect(listCalls(mock, '/api/catalogue/songs/')).toHaveLength(2));

    fireEvent.change(screen.getByRole('combobox', { name: 'Sort by' }), { target: { value: 'title' } });
    expect(await screen.findByText('title song 1')).toBeInTheDocument();

    // The old request is still open, yet the new list can load its next page.
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(await screen.findByText('title song 2')).toBeInTheDocument();

    // The old answer arriving late does not land in the new list.
    finishOld(json(page([song(2, '-created_at song 2')], { count: 45, next: 'next' })));
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.queryByText('-created_at song 2')).not.toBeInTheDocument();
    expect(screen.getByText('title song 2')).toBeInTheDocument();
  });

  it('shuffles with a seed in the URL, and "Shuffle again" picks a new order', async () => {
    const mock = mockApi({ songs: () => json(page([song(1, 'Airbag')])) });
    openAt('/catalogue');
    await screen.findByRole('list', { name: 'Songs' });

    fireEvent.change(screen.getByRole('combobox', { name: 'Sort by' }), { target: { value: 'shuffle' } });
    await waitFor(() => expect(location()).toMatch(/^\/catalogue\?sort=shuffle&seed=\d+$/));
    const seedOf = () => new URLSearchParams((location() ?? '').split('?')[1]).get('seed');
    const firstSeed = seedOf();
    await waitFor(() => expect(listCalls(mock, '/api/catalogue/songs/').at(-1)!
      .searchParams.get('seed')).toBe(firstSeed));
    expect(listCalls(mock, '/api/catalogue/songs/').at(-1)!.searchParams.get('ordering')).toBe('shuffle');

    fireEvent.click(screen.getByRole('button', { name: 'Shuffle again' }));
    await waitFor(() => expect(seedOf()).not.toBe(firstSeed));
  });

  it('sends no seed when the songs are not shuffled', async () => {
    const mock = mockApi({ songs: () => json(page([song(1, 'Airbag')])) });
    openAt('/catalogue?sort=title&seed=12');
    await screen.findByRole('list', { name: 'Songs' });
    expect(listCalls(mock, '/api/catalogue/songs/')[0].searchParams.has('seed')).toBe(false);
    expect(screen.queryByRole('button', { name: 'Shuffle again' })).not.toBeInTheDocument();
  });

  it('shows no pager and no Show more when everything fits', async () => {
    mockApi({ songs: () => json(page([song(1, 'Airbag')])) });
    openAt('/catalogue');
    await screen.findByRole('list', { name: 'Songs' });
    expect(screen.queryByRole('navigation', { name: 'Pages' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  });

  it('switches to albums and clears the song-only filters', async () => {
    const mock = mockApi({
      songs: () => json(page([song(1, 'Airbag')])),
      albums: () => json(page([album])),
    });
    openAt('/catalogue?genre=jazz&sort=title&page=2');
    await screen.findByRole('list', { name: 'Songs' });

    fireEvent.click(screen.getByRole('tab', { name: 'Albums' }));

    const card = (await screen.findByRole('link', { name: 'OK Computer' })).closest('article')!;
    expect(screen.getByRole('link', { name: 'OK Computer' })).toHaveAttribute('href', '/albums/3');
    expect(card).toHaveTextContent('radiohead · 1997 · 12 songs');
    expect(screen.getByRole('tab', { name: 'Albums' })).toHaveAttribute('aria-selected', 'true');
    expect(screen.queryByRole('combobox', { name: 'Genre' })).not.toBeInTheDocument();
    expect(location()).toBe('/catalogue?view=albums');

    const [call] = listCalls(mock, '/api/catalogue/albums/');
    expect(call.searchParams.get('ordering')).toBe('-created_at');
    expect(call.searchParams.has('genre')).toBe(false);
  });

  it('offers release date sorting for albums', async () => {
    const mock = mockApi({ albums: () => json(page([album])) });
    openAt('/catalogue?view=albums');
    await screen.findByRole('link', { name: 'OK Computer' });

    fireEvent.change(screen.getByRole('combobox', { name: 'Sort by' }), { target: { value: '-release_date' } });
    await screen.findByRole('link', { name: 'OK Computer' });
    expect(listCalls(mock, '/api/catalogue/albums/').at(-1)!.searchParams.get('ordering')).toBe('-release_date');
  });

  it('shows an empty state, worded for filters', async () => {
    mockApi({ songs: () => json(page([])) });
    openAt('/catalogue');
    expect(await screen.findByText('No songs have been published yet.')).toBeInTheDocument();
    cleanup();

    openAt('/catalogue?filter=zzz');
    expect(await screen.findByText('No songs match these filters.')).toBeInTheDocument();
  });

  it('shows an error with a retry that loads again', async () => {
    let fail = true;
    mockApi({ songs: () => (fail
      ? json({ error: { code: 'server_error', message: 'Boom' } }, 500)
      : json(page([song(1, 'Airbag')]))) });
    openAt('/catalogue');

    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load the songs.");
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'Airbag' })).toBeInTheDocument();
  });


  it('still works when the genre list cannot be loaded', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string) => (input.includes('genres')
      ? json({ error: { code: 'server_error', message: 'Boom' } }, 500)
      : json(page([song(1, 'Airbag')])))));
    openAt('/catalogue');

    expect(await screen.findByRole('link', { name: 'Airbag' })).toBeInTheDocument();
    expect(screen.queryByRole('combobox', { name: 'Genre' })).not.toBeInTheDocument();
  });
});
describe('Catalogue player and playlist integration (WBS-8.2, WBS-8.4)', () => {
  it('plays a catalogue song and appends another without interruption', async () => {
    mockCatalogueAudio();

    mockApi({
      songs: () => json(page([
        song(1, 'Airbag'),
        song(2, 'Creep'),
      ])),
    });

    openAt('/catalogue');

    fireEvent.click(await screen.findByRole('button', {
      name: 'Play Airbag',
    }));

    await waitFor(() =>
      expect(screen.getByTestId('playback-status'))
        .toHaveTextContent('playing'),
    );

    fireEvent.click(screen.getByRole('button', {
      name: 'Add Creep to queue',
    }));

    expect(screen.getByTestId('queue-ids').textContent)
      .toBe('1,2');

    expect(screen.getByTestId('current-track').textContent)
      .toBe('1');

    expect(screen.getByTestId('playback-status'))
      .toHaveTextContent('playing');
  });

  it('adds the selected catalogue song to a playlist', async () => {
    const playlist = {
      id: 42,
      name: 'Study music',
      owner: { id: 7, username: 'listener' },
      is_displayed: false,
      item_count: 0,
      created_at: '2026-12-05T10:00:00Z',
      updated_at: '2026-12-05T10:00:00Z',
    };

    const mock = vi.fn(async (
      input: string,
      init?: RequestInit,
    ) => {
      const url = new URL(input, 'http://test');

      if (url.pathname === '/api/catalogue/songs/genres/') {
        return json(['rock']);
      }

      if (url.pathname === '/api/catalogue/songs/') {
        return json(page([
          song(1, 'Airbag'),
          song(2, 'Creep'),
        ]));
      }

      if (url.pathname === '/api/playlists/') {
        return json(page([playlist]));
      }

      if (
        url.pathname === '/api/playlists/42/items/' &&
        init?.method === 'POST'
      ) {
        return json({
          id: 101,
          position: 0,
          song: song(2, 'Creep'),
          is_playable: true,
          added_at: '2026-12-09T10:00:00Z',
        }, 201);
      }

      return json({ detail: 'Not found.' }, 404);
    });

    vi.stubGlobal('fetch', mock);

    openAt('/catalogue');

    const list = await screen.findByRole('list', {
      name: 'Songs',
    });

    const rows = within(list).getAllByRole('listitem');

    fireEvent.click(within(rows[1]).getByRole('button', {
      name: 'Add to playlist',
    }));

    const select = await screen.findByRole('combobox', {
      name: 'Choose a playlist',
    });

    fireEvent.change(select, {
      target: { value: '42' },
    });

    fireEvent.click(screen.getByRole('button', {
      name: 'Add song',
    }));

    expect(await screen.findByText(
      'Song added to playlist.',
    )).toBeInTheDocument();

    expect(mock).toHaveBeenCalledWith(
      expect.stringContaining('/playlists/42/items/'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ song: 2 }),
      }),
    );
  });
});