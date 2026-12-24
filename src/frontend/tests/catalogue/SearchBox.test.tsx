import { act, cleanup, configure, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, useLocation, useNavigate } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { AppRoutes } from '../../src/app/AppRoutes';
import { SessionProvider } from '../../src/auth/SessionContext';

// These tests wait for the typing pause and render the whole app layout, which
// can take over the default 1 s when every test file runs at once (CI, slow machines).
configure({ asyncUtilTimeout: 5000 });

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json' },
  });
}

/** Search answers with one song named after the query; other calls get an empty page. */
function mockApi() {
  const mock = vi.fn(async (input: string) => {
    const url = new URL(input, 'http://test');
    if (url.pathname === '/api/search/') {
      const q = url.searchParams.get('q') ?? '';
      const song = {
        id: 1, title: `Song for ${q}`, artist: { id: 5, username: 'britney' }, album: null,
        album_title: null, genres: ['Pop'], cover: null, duration_seconds: 200,
      };
      if (url.searchParams.has('type')) return json({ count: 1, next: null, previous: null, results: [song] });
      const none = { count: 0, results: [] };
      return json({ query: q, songs: { count: 1, results: [song] }, albums: none, artists: none, rooms: none, users: none });
    }
    if (url.pathname === '/api/analytics/popular-genres/') return json([]);
    return json({ count: 0, next: null, previous: null, results: [] });
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

const searchCalls = (mock: ReturnType<typeof mockApi>) => mock.mock.calls
  .map(([input]) => new URL(input, 'http://test'))
  .filter((url) => url.pathname === '/api/search/')
  .map((url) => url.searchParams.get('q'));

/** Gives the test the router's location and navigate(), like a browser's address bar and Back. */
const router = {
  location: '',
  navigate: (() => undefined) as (to: string | number) => void,
};

function RouterProbe() {
  const location = useLocation();
  const navigate = useNavigate();
  router.location = location.pathname + location.search;
  router.navigate = (to) => { void navigate(to as string); };
  return null;
}

function openAt(path: string) {
  render(
    <SessionProvider initialValue={{ status: 'authenticated', role: 'listener', userId: '7' }}>
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
        <RouterProbe />
      </MemoryRouter>
    </SessionProvider>,
  );
  return router;
}

const box = () => screen.getByRole('textbox', { name: 'Search music' });
const where = (r: typeof router) => r.location;

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Top-bar search box (WBS-7.2)', { timeout: 15_000 }, () => {
  it('opens the search page while typing, without pressing Enter', async () => {
    const mock = mockApi();
    const router = openAt('/catalogue');

    for (const value of ['b', 'br', 'bri']) fireEvent.change(box(), { target: { value } });

    expect(await screen.findByRole('link', { name: 'Song for bri' })).toBeInTheDocument();
    expect(where(router)).toBe('/search?q=bri');
    // One search after the pause, not one per letter.
    expect(searchCalls(mock)).toEqual(['bri']);
  });

  it('updates the results in place as the user keeps typing', async () => {
    mockApi();
    const router = openAt('/catalogue');

    fireEvent.change(box(), { target: { value: 'br' } });
    await screen.findByRole('link', { name: 'Song for br' });
    fireEvent.change(box(), { target: { value: 'brit' } });
    await screen.findByRole('link', { name: 'Song for brit' });

    // Back leaves the search page in one step instead of going letter by letter.
    expect(where(router)).toBe('/search?q=brit');
    act(() => router.navigate(-1));
    await waitFor(() => expect(where(router)).toBe('/catalogue'));
  });

  it('keeps the old results on screen, dimmed, while the next search loads', async () => {
    mockApi();
    openAt('/catalogue');
    fireEvent.change(box(), { target: { value: 'br' } });
    await screen.findByRole('link', { name: 'Song for br' });

    // Hold the next answer back to look at the page in between.
    let answer: (response: Response) => void = () => undefined;
    vi.stubGlobal('fetch', vi.fn(() => new Promise<Response>((resolve) => { answer = resolve; })));
    fireEvent.change(box(), { target: { value: 'brit' } });

    await waitFor(() => expect(screen.getByRole('link', { name: 'Song for br' }).closest('[aria-busy]'))
      .toHaveAttribute('aria-busy', 'true'));
    expect(screen.queryByText('Searching…')).not.toBeInTheDocument();

    const none = { count: 0, results: [] };
    answer(json({ query: 'brit', songs: { count: 1, results: [{
      id: 2, title: 'Song for brit', artist: { id: 5, username: 'britney' }, album: null,
      album_title: null, genres: ['Pop'], cover: null, duration_seconds: 200,
    }] }, albums: none, artists: none, rooms: none, users: none }));
    const fresh = await screen.findByRole('link', { name: 'Song for brit' });
    expect(fresh.closest('[aria-busy]')).toHaveAttribute('aria-busy', 'false');
  });

  it('searches at once on Enter', async () => {
    mockApi();
    const router = openAt('/');

    fireEvent.change(box(), { target: { value: ' britney ' } });
    fireEvent.submit(box().closest('form')!);

    expect(where(router)).toBe('/search?q=britney');
    expect(await screen.findByRole('link', { name: 'Song for britney' })).toBeInTheDocument();
  });

  it('shows the current search after a reload or a link, and empties when leaving', async () => {
    mockApi();
    const router = openAt('/search?q=radiohead');
    expect(box()).toHaveValue('radiohead');

    act(() => router.navigate('/catalogue'));
    await waitFor(() => expect(box()).toHaveValue(''));
  });

  it('clearing the box on the search page goes back to the start', async () => {
    mockApi();
    const router = openAt('/search?q=britney');
    await screen.findByRole('link', { name: 'Song for britney' });

    fireEvent.change(box(), { target: { value: '' } });
    await waitFor(() => expect(where(router)).toBe('/search'));
    expect(await screen.findByText(/Use the search bar above/)).toBeInTheDocument();
  });

  it('keeps a "See all" section and starts again from page 1', async () => {
    mockApi();
    const router = openAt('/search?q=br&type=song&page=3');
    await screen.findByRole('link', { name: 'Song for br' });

    fireEvent.change(box(), { target: { value: 'brit' } });
    await waitFor(() => expect(where(router)).toBe('/search?q=brit&type=song'));
  });

  it('does not search when the box is only cleared on another page', async () => {
    const mock = mockApi();
    const router = openAt('/catalogue');

    fireEvent.change(box(), { target: { value: 'b' } });
    fireEvent.change(box(), { target: { value: '' } });
    await new Promise((resolve) => setTimeout(resolve, 400));

    expect(where(router)).toBe('/catalogue');
    expect(searchCalls(mock)).toEqual([]);
  });
});
