import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { catalogueRoutes } from '../../src/features/catalogue/routes';
import type { SearchResponse, SongResult } from '../../src/features/catalogue/api';

import { CatalogueTestPlayer } from './CatalogueTestPlayer';

const radiohead = { id: 5, username: 'radiohead' };

function song(id: number, title: string): SongResult {
  return {
    id, title, artist: radiohead, album: 2, album_title: 'In Rainbows',
    genres: ['Electronic'], cover: null, duration_seconds: 245, is_liked: false,
  };
}

const empty = { count: 0, results: [] };

function overview(sections: Partial<Omit<SearchResponse, 'query'>>, query = 'rad'): SearchResponse {
  return {
    query, songs: empty, albums: empty, artists: empty, rooms: empty, users: empty, ...sections,
  };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json' },
  });
}

function mockSearch(handler: (url: URL) => Response) {
  const mock = vi.fn(async (input: string) => handler(new URL(input, 'http://test')));
  vi.stubGlobal('fetch', mock);
  return mock;
}

const calls = (mock: ReturnType<typeof mockSearch>) =>
  mock.mock.calls.map(([input]) => new URL(input, 'http://test'));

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

describe('Search page (WBS-7.2)', () => {
  it('shows popular genres when there is no query, without searching', async () => {
    const mock = mockSearch(() => json([
      { name: 'Rock', song_count: 4 },
      { name: 'Jazz', song_count: 1 },
    ]));
    openAt('/search');

    expect(screen.getByRole('heading', { name: 'Search music', level: 1 })).toBeInTheDocument();
    const grid = await screen.findByRole('region', { name: 'Popular genres' });
    const tiles = within(grid).getAllByRole('link');
    expect(tiles.map((tile) => tile.textContent)).toEqual(['Rock4 songs', 'Jazz1 song']);
    expect(screen.queryByText(/Use the search bar above to find songs/)).not.toBeInTheDocument();
    expect(calls(mock).map((url) => url.pathname)).toEqual(['/api/analytics/popular-genres/']);
  });

  it('gives every genre tile its own colour, never the same twice', async () => {
    vi.spyOn(Math, 'random').mockReturnValue(359.75 / 360);
    const names = Array.from({ length: 14 }, (_, index) => ({ name: `Genre ${index}`, song_count: 1 }));
    mockSearch(() => json(names));
    openAt('/search');

    const grid = await screen.findByRole('region', { name: 'Popular genres' });
    const hues = within(grid).getAllByRole('link').map((tile) => Number(tile.style.getPropertyValue('--hue')));
    expect(hues).toHaveLength(14);
    expect(new Set(hues).size).toBe(14);
    hues.forEach((hue) => expect(hue).toBeGreaterThanOrEqual(0));
    hues.forEach((hue) => expect(hue).toBeLessThan(360));
  });

  it('opens the catalogue filtered by a genre', async () => {
    mockSearch(() => json([{ name: 'Hip-Hop & Rap', song_count: 2 }]));
    openAt('/search');

    fireEvent.click(await screen.findByRole('link', { name: /Hip-Hop & Rap/ }));

    expect(location()).toBe('/catalogue?genre=Hip-Hop+%26+Rap');
  });

  it.each([
    ['there are no genres yet', () => json([])],
    ['the genres fail to load', () => json({ detail: 'boom' }, 500)],
  ])('only shows the hint when %s', async (_case, respond) => {
    mockSearch(respond);
    openAt('/search');

    expect(await screen.findByText(/Use the search bar above to find songs/)).toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'Popular genres' })).not.toBeInTheDocument();
  });

  it('shows every section with results, in page order, with links', async () => {
    const mock = mockSearch(() => json(overview({
      songs: { count: 1, results: [song(3, 'Reckoner')] },
      albums: { count: 1, results: [{
        id: 2, title: 'In Rainbows', artist: radiohead, cover: null, release_date: '2007-10-10', song_count: 10,
      }] },
      artists: { count: 1, results: [{ id: 5, username: 'radiohead', song_count: 4 }] },
      rooms: { count: 1, results: [{
        id: 8, name: 'Radio night', host: { id: 7, username: 'deniz' },
        participant_count: 3, capacity: 10, current_song: { id: 3, title: 'Reckoner' },
      }] },
      users: { count: 1, results: [{ id: 12, username: 'radfan' }] },
    })));
    openAt('/search?q=rad');

    await screen.findByRole('region', { name: 'Artists' });
    const sections = screen.getAllByRole('region');
    expect(sections.map((s) => s.getAttribute('aria-label')))
      .toEqual(['Search', 'Artists', 'Songs', 'Albums', 'Live rooms', 'People']);

    const artists = screen.getByRole('region', { name: 'Artists' });
    expect(within(artists).getByRole('link', { name: 'radiohead' })).toHaveAttribute('href', '/musicians/5');
    expect(artists).toHaveTextContent('Artist · 4 songs');

    const songs = screen.getByRole('region', { name: 'Songs' });
    expect(within(songs).getByRole('link', { name: 'Reckoner' })).toHaveAttribute('href', '/tracks/3');

    const albums = screen.getByRole('region', { name: 'Albums' });
    expect(within(albums).getByRole('link', { name: 'In Rainbows' })).toHaveAttribute('href', '/albums/2');

    const rooms = screen.getByRole('region', { name: 'Live rooms' });
    expect(within(rooms).getByRole('link', { name: 'Radio night' })).toHaveAttribute('href', '/rooms/8');
    expect(rooms).toHaveTextContent('Hosted by deniz · 3/10 listening · Playing Reckoner');

    const people = screen.getByRole('region', { name: 'People' });
    expect(within(people).getByRole('link', { name: 'radfan' })).toHaveAttribute('href', '/users/12');

    const [call] = calls(mock);
    expect(call.pathname).toBe('/api/search/');
    expect(call.searchParams.get('q')).toBe('rad');
    expect(call.searchParams.get('limit')).toBe('5');
    expect(call.searchParams.has('type')).toBe(false);
  });

  it('shows people with their display name, @username and picture', async () => {
    mockSearch(() => json(overview({
      artists: { count: 1, results: [{
        id: 5, username: 'radiohead', display_name: 'Radiohead', avatar_url: 'https://cdn.test/r.jpg',
        role: 'musician', is_following: false, song_count: 1,
      }] },
      users: { count: 1, results: [{
        id: 12, username: 'radfan', display_name: 'Rad Fan', avatar_url: null,
        role: 'listener', is_following: true,
      }] },
    })));
    const { container } = openAt('/search?q=rad');

    const artists = await screen.findByRole('region', { name: 'Artists' });
    expect(within(artists).getByRole('link', { name: 'Radiohead' })).toHaveAttribute('href', '/musicians/5');
    expect(artists).toHaveTextContent('@radiohead · Artist · 1 song');
    expect(artists.querySelector('img.avatar')).toHaveAttribute('src', 'https://cdn.test/r.jpg');

    const people = screen.getByRole('region', { name: 'People' });
    expect(within(people).getByRole('link', { name: 'Rad Fan' })).toHaveAttribute('href', '/users/12');
    expect(people).toHaveTextContent('@radfan · Listener');
    expect(people.querySelector('.avatar-initials')).toHaveTextContent('RF'); // no picture
    expect(container.querySelector('.cat-person .cat-avatar')).toBeNull(); // no generic icons for people
  });

  it('leaves out empty sections', async () => {
    mockSearch(() => json(overview({ songs: { count: 1, results: [song(3, 'Reckoner')] } })));
    openAt('/search?q=reck');

    await screen.findByRole('region', { name: 'Songs' });
    expect(screen.queryByRole('region', { name: 'Artists' })).not.toBeInTheDocument();
    expect(screen.queryByRole('region', { name: 'People' })).not.toBeInTheDocument();
  });

  it('links to "See all" only when a section has more than it shows', async () => {
    mockSearch(() => json(overview({
      songs: { count: 12, results: [1, 2, 3, 4, 5].map((n) => song(n, `Song ${n}`)) },
      users: { count: 1, results: [{ id: 12, username: 'radfan' }] },
    })));
    openAt('/search?q=rad');

    const songs = await screen.findByRole('region', { name: 'Songs' });
    expect(within(songs).getByRole('link', { name: /See all 12/ })).toHaveAttribute('href', '/search?q=rad&type=song');
    const people = screen.getByRole('region', { name: 'People' });
    expect(within(people).queryByRole('link', { name: /See all/ })).not.toBeInTheDocument();
  });

  it('says so when nothing matches', async () => {
    mockSearch(() => json(overview({}, 'zzzz')));
    openAt('/search?q=zzzz');
    expect(await screen.findByText(/No results for “zzzz”/)).toBeInTheDocument();
  });



  it('shows one section page by page with "See all"', async () => {
    const mock = mockSearch((url) => {
      const n = Number(url.searchParams.get('page'));
      return json({
        count: 25, next: n === 1 ? 'next' : null, previous: n === 2 ? 'prev' : null,
        results: [song(n, `Song on page ${n}`)],
      });
    });
    openAt('/search?q=rad&type=song');

    expect(await screen.findByRole('link', { name: 'Song on page 1' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Songs', level: 2 })).toBeInTheDocument();
    expect(screen.getByText('25 results')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /All results for “rad”/ })).toHaveAttribute('href', '/search?q=rad');

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(await screen.findByRole('link', { name: 'Song on page 2' })).toBeInTheDocument();
    expect(location()).toBe('/search?q=rad&type=song&page=2');

    const [first, second] = calls(mock);
    expect(Object.fromEntries(first.searchParams)).toEqual({ q: 'rad', type: 'song', page: '1', page_size: '20' });
    expect(second.searchParams.get('page')).toBe('2');
  });


  it('treats an unknown type as the overview', async () => {
    const mock = mockSearch(() => json(overview({ songs: { count: 1, results: [song(3, 'Reckoner')] } })));
    openAt('/search?q=rad&type=password');
    await screen.findByRole('region', { name: 'Songs' });
    expect(calls(mock)[0].searchParams.has('type')).toBe(false);
  });

  it('shows an error with a retry', async () => {
    let fail = true;
    mockSearch(() => (fail
      ? json({ error: { code: 'server_error', message: 'Boom' } }, 500)
      : json(overview({ songs: { count: 1, results: [song(3, 'Reckoner')] } }))));
    openAt('/search?q=rad');

    expect(await screen.findByRole('alert')).toHaveTextContent("Search isn't working right now.");
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('link', { name: 'Reckoner' })).toBeInTheDocument();
  });
});

describe('Hearts on search results', () => {
  it('shows whether each song is liked', async () => {
    mockSearch(() => json(overview({
      songs: { count: 2, results: [{ ...song(3, 'Reckoner'), is_liked: true }, song(4, 'Nude')] },
    })));
    openAt('/search?q=rad');

    expect(await screen.findByRole('button', { name: 'Unlike Reckoner' }))
      .toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Like Nude' }))
      .toHaveAttribute('aria-pressed', 'false');
  });
});
