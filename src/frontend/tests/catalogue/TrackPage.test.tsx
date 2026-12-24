import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { catalogueRoutes } from '../../src/features/catalogue/routes';
import type { Song } from '../../src/features/catalogue/api';

import { CatalogueTestPlayer } from './CatalogueTestPlayer';
import { mockCatalogueAudio } from './mockCatalogueAudio';

const radiohead = { id: 5, username: 'radiohead' };

function song(id: number, title: string, extra: Partial<Song> = {}): Song {
  return {
    id, title, artist: radiohead, album: 2, album_title: 'In Rainbows', track_number: 2,
    genres: ['Electronic'], cover: null, duration_seconds: 290, is_published: true,
    like_count: 4, is_liked: false, created_at: '2026-11-28T17:40:12+03:00', ...extra,
  };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json' },
  });
}

type Handler = (url: URL, init?: RequestInit) => Response | Promise<Response>;

/** The song itself, its artist's other songs, and like/unlike. */
function mockApi(current: Song, { others = [] as Song[], like }: { others?: Song[]; like?: Handler } = {}) {
  const mock = vi.fn(async (input: string, init?: RequestInit) => {
    const url = new URL(input, 'http://test');
    if (url.pathname === `/api/catalogue/songs/${current.id}/`) return json(current);
    if (url.pathname === `/api/catalogue/songs/${current.id}/like/` && like) return like(url, init);
    if (url.pathname === '/api/catalogue/songs/') {
      const results = [current, ...others];
      return json({ count: results.length, next: null, previous: null, results });
    }
    return json({ error: { code: 'not_found', message: 'Not found.' } }, 404);
  });
  vi.stubGlobal('fetch', mock);
  return mock;
}

const requests = (mock: ReturnType<typeof mockApi>) => mock.mock.calls.map(([input, init]) => ({
  url: new URL(input, 'http://test'), method: init?.method ?? 'GET',
}));

function openAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <CatalogueTestPlayer>
        <Routes>{catalogueRoutes}</Routes>
      </CatalogueTestPlayer>
    </MemoryRouter>
  );
}

const likeButton = () => screen.getByRole('button', { name: /Like/ });

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Track page (WBS-7.2)', () => {
  it('shows the song details with links to the artist and album', async () => {
    mockApi(song(3, 'Reckoner'));
    openAt('/tracks/3');

    expect(screen.getByRole('status')).toHaveTextContent('Loading track');
    expect(await screen.findByRole('heading', { name: 'Reckoner', level: 1 })).toBeInTheDocument();
    // A long name is cut to one line; the full one shows on hover.
    expect(screen.getByRole('heading', { level: 1 })).toHaveAttribute('title', 'Reckoner');
    expect(screen.getByRole('link', { name: 'radiohead' })).toHaveAttribute('href', '/musicians/5');
    expect(screen.getByRole('link', { name: 'In Rainbows' })).toHaveAttribute('href', '/albums/2');
    expect(screen.queryByText(/track 2/)).not.toBeInTheDocument(); // the track number is not shown
    expect(screen.getByText('Electronic')).toBeInTheDocument();
    expect(screen.getByText('4:50')).toBeInTheDocument();
    expect(screen.getByText(/2026/)).toBeInTheDocument();
    expect(screen.getByText('4 likes')).toBeInTheDocument();
    expect(screen.queryByText(/Draft/)).not.toBeInTheDocument();
  });

  it('lists every genre of a song with several', async () => {
    mockApi(song(3, 'Reckoner', { genres: ['Electronic', 'Rock'] }));
    openAt('/tracks/3');

    expect(await screen.findByText('Genres')).toBeInTheDocument();
    // Each genre opens the catalogue filtered by it.
    expect(screen.getByText('Genres').nextElementSibling).toHaveTextContent('Electronic, Rock');
    expect(screen.getByRole('link', { name: 'Electronic' })).toHaveAttribute('href', '/catalogue?genre=Electronic');
    expect(screen.getByRole('link', { name: 'Rock' })).toHaveAttribute('href', '/catalogue?genre=Rock');
  });

  it('leaves out the genre row when a song has none', async () => {
    mockApi(song(3, 'Reckoner', { genres: [] }));
    openAt('/tracks/3');

    await screen.findByRole('heading', { name: 'Reckoner', level: 1 });
    expect(screen.queryByText(/^Genres?$/)).not.toBeInTheDocument();
  });

  it('shows a single without album details', async () => {
    mockApi(song(3, 'Creep', { album: null, album_title: null, track_number: null }));
    openAt('/tracks/3');

    await screen.findByRole('heading', { name: 'Creep', level: 1 });
    expect(screen.queryByText(/track \d/)).not.toBeInTheDocument();
    // Only the artist and the genre link somewhere: there is no album to open.
    expect(screen.getAllByRole('link').map((link) => link.getAttribute('href')))
      .toEqual(['/musicians/5', '/catalogue?genre=Electronic']);
  });

  it('likes a song: the heart turns on at once and the count comes from the server', async () => {
    let answer: (response: Response) => void = () => undefined;
    const mock = mockApi(song(3, 'Reckoner'), {
      like: () => new Promise<Response>((resolve) => { answer = resolve; }),
    });
    openAt('/tracks/3');
    await screen.findByRole('heading', { name: 'Reckoner' });
    expect(likeButton()).toHaveAttribute('aria-pressed', 'false');

    fireEvent.click(likeButton());
    expect(likeButton()).toHaveAttribute('aria-pressed', 'true');
    expect(likeButton()).toHaveTextContent('Liked');
    expect(screen.getByText('5 likes')).toBeInTheDocument();
    expect(likeButton()).toBeDisabled(); // no double clicks while it's sending

    answer(json({ liked: true, like_count: 7 }, 201));
    expect(await screen.findByText('7 likes')).toBeInTheDocument();
    expect(likeButton()).toBeEnabled();
    expect(requests(mock).filter((r) => r.url.pathname.endsWith('/like/')).map((r) => r.method))
      .toEqual(['POST']);
  });

  it('unlikes a liked song with DELETE', async () => {
    const mock = mockApi(song(3, 'Reckoner', { is_liked: true, like_count: 1 }), {
      like: () => json({ liked: false, like_count: 0 }),
    });
    openAt('/tracks/3');
    await screen.findByRole('heading', { name: 'Reckoner' });
    expect(likeButton()).toHaveAttribute('aria-pressed', 'true');

    fireEvent.click(likeButton());
    expect(await screen.findByText('0 likes')).toBeInTheDocument();
    expect(likeButton()).toHaveAttribute('aria-pressed', 'false');
    expect(requests(mock).find((r) => r.url.pathname.endsWith('/like/'))!.method).toBe('DELETE');
  });

  it('asks logged-out users to sign in and puts the like back', async () => {
    mockApi(song(3, 'Reckoner'), {
      like: () => json({ error: { code: 'not_authenticated', message: 'Login required.' } }, 401),
    });
    openAt('/tracks/3');
    await screen.findByRole('heading', { name: 'Reckoner' });

    fireEvent.click(likeButton());
    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Sign in to like songs.');
    expect(within(alert).getByRole('link', { name: 'Sign in' })).toHaveAttribute('href', '/login');
    expect(likeButton()).toHaveAttribute('aria-pressed', 'false');
    expect(screen.getByText('4 likes')).toBeInTheDocument();
  });

  it('puts the like back when the server fails', async () => {
    mockApi(song(3, 'Reckoner'), {
      like: () => json({ error: { code: 'server_error', message: 'Boom' } }, 500),
    });
    openAt('/tracks/3');
    await screen.findByRole('heading', { name: 'Reckoner' });

    fireEvent.click(likeButton());
    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t update your like.');
    expect(screen.getByText('4 likes')).toBeInTheDocument();
  });

  it('marks the owner’s draft and does not let it be liked', async () => {
    mockApi(song(3, 'Bodysnatchers', { is_published: false, like_count: 0 }));
    openAt('/tracks/3');

    await screen.findByRole('heading', { name: 'Bodysnatchers' });
    expect(screen.getByText('Draft · only you can see this')).toBeInTheDocument();
    expect(likeButton()).toBeDisabled();
  });

  it('lists more songs by the artist, without the current one', async () => {
    const mock = mockApi(song(3, 'Reckoner'), {
      others: [song(5, '15 Step'), song(6, 'Nude')],
    });
    openAt('/tracks/3');

    const more = await screen.findByRole('region', { name: 'More by radiohead' });
    const titles = within(more).getAllByRole('listitem').map((row) => within(row).getAllByRole('link')[0].textContent);
    expect(titles).toEqual(['15 Step', 'Nude']);

    const list = requests(mock).find((r) => r.url.pathname === '/api/catalogue/songs/')!;
    expect(list.url.searchParams.get('artist')).toBe('5');
    expect(list.url.searchParams.get('page_size')).toBe('6');
  });

  it('leaves out "More by" when the artist has no other songs', async () => {
    mockApi(song(3, 'Reckoner'));
    openAt('/tracks/3');
    await screen.findByRole('heading', { name: 'Reckoner' });
    await waitFor(() => expect(screen.queryByRole('region', { name: /More by/ })).not.toBeInTheDocument());
  });

  it('says the track is not found for unknown, unpublished or removed songs', async () => {
    mockApi(song(3, 'Reckoner'));
    openAt('/tracks/999');

    expect(await screen.findByRole('heading', { name: 'Track not found', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse the catalogue' })).toHaveAttribute('href', '/catalogue');
  });

  it('does not ask the server about ids that cannot exist', async () => {
    const mock = mockApi(song(3, 'Reckoner'));
    openAt('/tracks/abc');

    expect(await screen.findByRole('heading', { name: 'Track not found' })).toBeInTheDocument();
    expect(mock).not.toHaveBeenCalled();
  });

  it('shows an error with a retry when loading fails', async () => {
    let fail = true;
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      if (fail) return json({ error: { code: 'server_error', message: 'Boom' } }, 500);
      return input.includes('/songs/3/') ? json(song(3, 'Reckoner'))
        : json({ count: 0, next: null, previous: null, results: [] });
    }));
    openAt('/tracks/3');

    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load this track.");
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Reckoner', level: 1 })).toBeInTheDocument();
  });
});
describe('Track detail playback integration (WBS-8.2)', () => {
  it('plays a song directly from its detail page', async () => {
    mockCatalogueAudio();

    mockApi(song(3, 'Reckoner'));

    openAt('/tracks/3');

    fireEvent.click(await screen.findByRole('button', {
      name: 'Play Reckoner',
    }));

    await waitFor(() =>
      expect(screen.getByTestId('playback-status'))
        .toHaveTextContent('playing'),
    );

    expect(screen.getByTestId('queue-ids').textContent)
      .toBe('3');

    expect(screen.getByTestId('current-track').textContent)
      .toBe('3');
  });

  it('disables playback and playlist actions for a draft', async () => {
    mockApi(song(3, 'Draft track', {
      is_published: false,
    }));

    openAt('/tracks/3');

    expect(await screen.findByRole('button', {
      name: 'Play Draft track',
    })).toBeDisabled();

    expect(screen.getByRole('button', {
      name: 'Add Draft track to queue',
    })).toBeDisabled();

    expect(screen.getByRole('button', {
      name: 'Add to playlist',
    })).toBeDisabled();

    expect(screen.getByTestId('queue-ids'))
      .toBeEmptyDOMElement();
  });
});