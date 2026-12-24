// Homepage discovery sections tests (WBS-7.5).

import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AppRoutes } from '../../src/app/AppRoutes';
import { SessionProvider } from '../../src/auth/SessionContext';
import type { BrowseFeed, DiscoverySong } from '../../src/features/discovery/api';
import type { Room } from '../../src/features/rooms/api';

const fetchMock = vi.fn<typeof fetch>();

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function song(id: number, title: string, artist: string): DiscoverySong {
  return {
    id,
    title,
    artist: { id: id + 100, username: artist },
    album: null,
    album_title: null,
    genre: 'jazz',
    cover: null,
    duration_seconds: 200,
  };
}

const room: Room = {
  id: 42,
  name: 'Late Night Sessions',
  host: { id: 1, username: 'host-user' },
  participant_count: 1,
  capacity: 10,
  current_song: { id: 12, title: 'Midnight' },
  is_private: false,
  auto_approve: true,
  invite_token: 'secret-token',
  created_at: '2026-12-05T10:00:00Z',
};

function album(id: number, title: string, artist: string, songCount: number) {
  return {
    id,
    title,
    artist: { id: id + 200, username: artist },
    description: '',
    cover: null,
    release_date: null,
    song_count: songCount,
    created_at: '2026-12-01T10:00:00Z',
    updated_at: '2026-12-01T10:00:00Z',
  };
}

const feed: BrowseFeed = {
  rooms: [room],
  trending: [song(1, 'Blue Hour', 'nova'), song(2, 'Deep Blue', 'echo')],
  new_songs: [song(3, 'Sunrise', 'sunny')],
  new_albums: [album(5, 'Morning', 'dawn', 12), album(6, 'Solo EP', 'mono', 1)],
};

const emptyFeed: BrowseFeed = { rooms: [], trending: [], new_songs: [], new_albums: [] };
const recent = [song(7, 'Midnight Drive', 'luna')];

type Handler = () => Response;

/** Answers by URL; anything else is a 404 so a stray request cannot pass unnoticed. */
function routeFetch(handlers: { browse: Handler; recent: Handler }) {
  fetchMock.mockImplementation(async (input) => {
    const url = String(input);
    if (url.includes('/analytics/browse/')) return handlers.browse();
    if (url.includes('/analytics/recently-played/')) return handlers.recent();
    return json({ detail: 'Not found' }, 404);
  });
}

function callsTo(part: string) {
  return fetchMock.mock.calls.filter(([input]) => String(input).includes(part));
}

function openHome() {
  return render(
    <SessionProvider
      initialValue={{ status: 'authenticated', role: 'listener', userId: '7' }}
    >
      <MemoryRouter initialEntries={['/']}>
        <AppRoutes />
      </MemoryRouter>
    </SessionProvider>,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('Homepage discovery (WBS-7.5)', () => {
  it('keeps the hero and drops the foundation placeholders', async () => {
    routeFetch({ browse: () => json(feed), recent: () => json(recent) });

    openHome();

    expect(screen.getByRole('heading', { level: 1, name: /Find your rhythm/ })).toBeInTheDocument();
    await screen.findByText('Late Night Sessions');
    expect(screen.queryByText('Make yourself at home')).not.toBeInTheDocument();
    expect(screen.queryByText('Frontend foundation preview')).not.toBeInTheDocument();
    expect(screen.queryByText(/Layout and navigation are functional/)).not.toBeInTheDocument();
  });

  it('shows a loading message while the feed loads', async () => {
    routeFetch({ browse: () => json(feed), recent: () => json(recent) });

    openHome();

    expect(screen.getByText('Loading discovery...')).toBeInTheDocument();
    await screen.findByText('Late Night Sessions');
    expect(screen.queryByText('Loading discovery...')).not.toBeInTheDocument();
  });

  it('covers open the song or album page, and Play is a button of its own', async () => {
    const onAlbum = { ...song(4, 'On an album', 'sunny'), album: 5, album_title: 'Morning' };
    routeFetch({
      browse: () => json({ ...feed, new_songs: [...feed.new_songs, onAlbum] }),
      recent: () => json([]),
    });
    openHome();
    await screen.findByText('Sunrise');

    const coverOf = (title: string) => screen.getByRole('link', { name: title })
      .closest('li')!.querySelector('.cover-link');
    expect(coverOf('Blue Hour')).toHaveAttribute('href', '/tracks/1');
    expect(coverOf('Sunrise')).toHaveAttribute('href', '/tracks/3');
    expect(coverOf('Solo EP')).toHaveAttribute('href', '/albums/6');
    const play = screen.getByRole('button', { name: 'Play Sunrise' });
    expect(play.closest('a')).toBeNull();
    expect(play.querySelector('.disc-cover')).toBeNull();

    // An album track should not get a second release card beside its album.
    const single = screen.getByRole('link', { name: 'Sunrise' }).closest('li')!;
    expect(single).toHaveTextContent('Single');
    expect(screen.queryByRole('link', { name: 'On an album' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Sunrise' })).toHaveAttribute('title', 'Sunrise');
  });

  it('asks for the browse feed and the recently played list once each', async () => {
    routeFetch({ browse: () => json(feed), recent: () => json(recent) });

    openHome();
    await screen.findByText('Late Night Sessions');

    expect(callsTo('/analytics/browse/')).toHaveLength(1);
    expect(callsTo('/analytics/recently-played/')).toHaveLength(1);
  });

  it('shows live rooms as cards that link to the room and hide the invite token', async () => {
    routeFetch({ browse: () => json(feed), recent: () => json(recent) });

    openHome();

    expect(await screen.findByRole('heading', { level: 2, name: 'Live rooms' })).toBeInTheDocument();
    expect(screen.getByText('Late Night Sessions')).toBeInTheDocument();
    expect(screen.getByText('Hosted by host-user')).toBeInTheDocument();
    expect(screen.getByLabelText('1/10 participants')).toBeInTheDocument();
    expect(screen.getByText('Midnight')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'View room' })).toHaveAttribute('href', '/rooms/42');
    expect(screen.queryByText('secret-token')).not.toBeInTheDocument();
  });

  it('room cards show the cover, artist and timestamp, and fill one person per seat taken', async () => {
    const playing: Room = {
      ...room,
      participant_count: 3,
      now_playing: {
        cover: 'https://media.test/midnight.jpg', artist: 'night-artist',
        duration_seconds: 227, position_seconds: 83, is_playing: false,
      },
    };
    routeFetch({ browse: () => json({ ...feed, rooms: [playing] }), recent: () => json(recent) });

    const { container } = openHome();

    expect(await screen.findByText('Midnight')).toBeInTheDocument();
    expect(screen.getByText('night-artist')).toBeInTheDocument();
    expect(screen.getByText('Paused')).toBeInTheDocument();
    expect(screen.getByText('1:23 / 3:47')).toBeInTheDocument();
    expect(container.querySelector('.room-tile-cover img')).toHaveAttribute('src', 'https://media.test/midnight.jpg');
    expect(screen.getByLabelText('3/10 participants')).toBeInTheDocument();
    expect(container.querySelectorAll('.room-seat')).toHaveLength(10);
    expect(container.querySelectorAll('.room-seat-on')).toHaveLength(3);
  });

  it('puts "From your artists" right after Live rooms, above Trending, and has no On repeat', async () => {
    const followed = {
      count: 1, next: null, previous: null,
      results: [{ id: 30, username: 'nova', display_name: 'Nova', avatar_url: null, role: 'musician', is_following: true }],
    };
    const artistSong = {
      id: 90, title: 'Fresh Cut', artist: { id: 30, username: 'nova' }, album: null, album_title: null,
      track_number: null, genres: [], cover: null, duration_seconds: 180, is_published: true,
      like_count: 0, is_liked: false, created_at: '2026-12-18T10:00:00Z',
    };
    fetchMock.mockImplementation(async (input) => {
      const url = String(input);
      if (url.includes('/analytics/browse/')) return json(feed);
      if (url.includes('/analytics/recently-played/')) return json(recent);
      if (url.includes('/following/')) return json(followed);
      if (url.includes('/catalogue/songs/')) return json({ count: 1, next: null, previous: null, results: [artistSong] });
      return json({ detail: 'Not found' }, 404);
    });

    openHome();

    await screen.findByRole('heading', { level: 2, name: 'From your artists' });
    const headings = screen.getAllByRole('heading', { level: 2 }).map((heading) => heading.textContent);
    expect(headings.slice(0, 4)).toEqual(['Live rooms', 'From your artists', 'Trending this week', 'New releases']);
    expect(screen.queryByRole('heading', { name: 'On repeat' })).not.toBeInTheDocument();
    expect(callsTo('/analytics/my-stats/')).toHaveLength(0);
  });

  it('mixes album and single release cards in date order without subheadings', async () => {
    const single = { ...feed.new_songs[0], created_at: '2026-12-02T10:00:00Z' };
    const newestAlbum = { ...feed.new_albums[0], created_at: '2026-12-03T10:00:00Z' };
    routeFetch({ browse: () => json({
      ...feed, new_songs: [], new_singles: [single],
      new_albums: [newestAlbum, feed.new_albums[1]],
    }), recent: () => json(recent) });
    openHome();

    const releases = await screen.findByRole('list', { name: 'New releases' });
    expect(within(releases).getAllByRole('listitem').map((item) =>
      within(item).getByRole('link').textContent,
    )).toEqual(['Morning', 'Sunrise', 'Solo EP']);
    expect(within(releases).getByRole('button', { name: 'Play Sunrise' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'New albums' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'New songs' })).not.toBeInTheDocument();
  });

  it('centres the carousel arrows between the rows when New releases is two rows high', async () => {
    const many = Array.from({ length: 8 }, (_, i) => ({ ...feed.new_albums[0], id: 100 + i, title: `Album ${i}` }));
    routeFetch({ browse: () => json({ ...feed, new_songs: [], new_singles: [], new_albums: many }), recent: () => json(recent) });
    openHome();

    const releases = await screen.findByRole('list', { name: 'New releases' });
    expect(releases).toHaveClass('disc-carousel-grid');
    expect(releases.closest('.disc-carousel')).toHaveClass('disc-carousel-two-rows');
  });

  it('scrolls a long carousel by whole columns and disables arrows at its ends', async () => {
    const many = Array.from({ length: 17 }, (_, i) => song(100 + i, `Long song title ${i}`, 'Artist'));
    routeFetch({ browse: () => json({ ...feed, trending: many }), recent: () => json([]) });
    openHome();
    const track = await screen.findByRole('list', { name: 'Trending this week' });
    const viewport = track.closest<HTMLElement>('.disc-carousel-viewport')!;
    const scrollTo = vi.fn();
    Object.defineProperties(viewport, {
      clientWidth: { configurable: true, value: 500 },
      scrollWidth: { configurable: true, value: 2844 },
      scrollTo: { configurable: true, value: scrollTo },
    });
    const cards = within(track).getAllByRole('listitem');
    expect(cards).toHaveLength(17);
    cards.forEach((card, index) => {
      card.getBoundingClientRect = () => new DOMRect(index * 168, 0, 150, 180);
    });

    fireEvent.scroll(viewport);
    const back = screen.getByRole('button', { name: 'Scroll trending back' });
    const forward = screen.getByRole('button', { name: 'Scroll trending forward' });
    expect(back).toBeDisabled();
    expect(forward).toBeEnabled();
    fireEvent.click(forward);
    expect(scrollTo).toHaveBeenCalledWith({ left: 336, behavior: expect.any(String) });

    viewport.scrollLeft = 2344;
    fireEvent.scroll(viewport);
    expect(back).toBeEnabled();
    expect(forward).toBeDisabled();
  });

  it('keeps one-row carousels in the normal arrow position', async () => {
    routeFetch({ browse: () => json(feed), recent: () => json(recent) });
    openHome();

    const releases = await screen.findByRole('list', { name: 'New releases' });
    expect(releases).not.toHaveClass('disc-carousel-grid');
    expect(releases.closest('.disc-carousel')).not.toHaveClass('disc-carousel-two-rows');
  });

  it('says so when a live room has no track playing', async () => {
    routeFetch({
      browse: () => json({ ...feed, rooms: [{ ...room, current_song: null }] }),
      recent: () => json([]),
    });

    openHome();

    expect(await screen.findByText('No track playing')).toBeInTheDocument();
  });

  it('lists trending songs in order, each linking to its track page', async () => {
    routeFetch({ browse: () => json(feed), recent: () => json(recent) });

    openHome();

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Trending this week' }),
    ).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Trending this week' });
    const items = within(list).getAllByRole('listitem');
    expect(items).toHaveLength(2);
    expect(within(items[0]).getByRole('link', { name: 'Blue Hour' })).toHaveAttribute(
      'href',
      '/tracks/1',
    );
    expect(within(items[0]).getByText('nova')).toBeInTheDocument();
    expect(within(items[0]).getByText('1')).toBeInTheDocument();
    expect(within(items[1]).getByRole('link', { name: 'Deep Blue' })).toHaveAttribute(
      'href',
      '/tracks/2',
    );
    expect(within(items[1]).getByText('2')).toBeInTheDocument();
  });

  it('shows new songs and new albums under New releases', async () => {
    routeFetch({ browse: () => json(feed), recent: () => json(recent) });

    openHome();

    expect(await screen.findByRole('heading', { level: 2, name: 'New releases' })).toBeInTheDocument();

    const songs = screen.getByRole('list', { name: 'New releases' });
    expect(within(songs).getByRole('link', { name: 'Sunrise' })).toHaveAttribute('href', '/tracks/3');
    expect(within(songs).getByText('sunny')).toBeInTheDocument();

    expect(screen.queryByRole('heading', { level: 3, name: 'New albums' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Morning' })).toHaveAttribute('href', '/albums/5');
    expect(screen.getByText('dawn')).toBeInTheDocument();
    expect(screen.getByText('Album · 12 songs')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Solo EP' })).toHaveAttribute('href', '/albums/6');
    expect(screen.getByText('Album · 1 song')).toBeInTheDocument();
  });

  it('renders song and album cover URLs and falls back when a cover fails', async () => {
    const coveredFeed = {
      ...feed,
      trending: [{ ...feed.trending[0], cover: 'https://cdn.test/trending.png' }],
      new_songs: [{ ...feed.new_songs[0], cover: 'https://cdn.test/song.png' }],
      new_albums: [{ ...feed.new_albums[0], cover: 'https://cdn.test/album.png' }],
    };
    const coveredRecent = [{ ...recent[0], cover: 'https://cdn.test/recent.png' }];
    routeFetch({ browse: () => json(coveredFeed), recent: () => json(coveredRecent) });

    openHome();

    for (const [title, cover] of [
      ['Blue Hour', 'trending'],
      ['Sunrise', 'song'],
      ['Midnight Drive', 'recent'],
    ]) {
      const row = (await screen.findByRole('link', { name: title })).closest('li');
      expect(row?.querySelector('img')).toHaveAttribute('src', `https://cdn.test/${cover}.png`);
    }
    const albumCard = (await screen.findByRole('link', { name: 'Morning' })).closest('article');
    const img = albumCard?.querySelector('img');
    expect(img).toHaveAttribute('src', 'https://cdn.test/album.png');
    fireEvent.error(img!);
    expect(albumCard?.querySelector('img')).toBeNull();
    expect(albumCard?.querySelector('.cat-cover svg')).not.toBeNull();
  });

  it('shows the signed-in user’s recently played songs', async () => {
    routeFetch({ browse: () => json(feed), recent: () => json(recent) });

    openHome();

    expect(
      await screen.findByRole('heading', { level: 2, name: 'Recently played' }),
    ).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Recently played' });
    expect(within(list).getByRole('link', { name: 'Midnight Drive' })).toHaveAttribute(
      'href',
      '/tracks/7',
    );
    expect(within(list).getByText('luna')).toBeInTheDocument();
  });

  it('hides sections that have nothing to show', async () => {
    routeFetch({
      browse: () => json({ ...emptyFeed, new_songs: feed.new_songs }),
      recent: () => json([]),
    });

    openHome();

    expect(await screen.findByRole('heading', { level: 2, name: 'New releases' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Live rooms' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Trending this week' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'New albums' })).not.toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Recently played' })).not.toBeInTheDocument();
  });

  it('points to the catalogue when the whole feed is empty', async () => {
    routeFetch({ browse: () => json(emptyFeed), recent: () => json([]) });

    openHome();

    expect(await screen.findByText(/Nothing here yet/)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Explore the catalogue' })).toHaveAttribute(
      'href',
      '/catalogue',
    );
    expect(screen.queryByRole('heading', { name: 'Live rooms' })).not.toBeInTheDocument();
  });

  it('reports a failed feed, keeps recently played and retries', async () => {
    let failing = true;
    routeFetch({
      browse: () => (failing ? json({ detail: 'Service unavailable' }, 503) : json(feed)),
      recent: () => json(recent),
    });

    openHome();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('Service unavailable');
    expect(screen.getByRole('heading', { level: 2, name: 'Recently played' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Live rooms' })).not.toBeInTheDocument();

    failing = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));

    expect(await screen.findByText('Late Night Sessions')).toBeInTheDocument();
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(callsTo('/analytics/browse/')).toHaveLength(2);
    expect(callsTo('/analytics/recently-played/')).toHaveLength(1);
  });

  it('keeps the feed when recently played fails, and retries only that list', async () => {
    let failing = true;
    routeFetch({
      browse: () => json(feed),
      recent: () => (failing ? json({ detail: 'History offline' }, 500) : json(recent)),
    });

    openHome();

    const alert = await screen.findByRole('alert');
    expect(alert).toHaveTextContent('History offline');
    expect(screen.getByRole('heading', { level: 2, name: 'Live rooms' })).toBeInTheDocument();

    failing = false;
    fireEvent.click(within(alert).getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('link', { name: 'Midnight Drive' })).toBeInTheDocument();
    expect(callsTo('/analytics/browse/')).toHaveLength(1);
    expect(callsTo('/analytics/recently-played/')).toHaveLength(2);
  });
});
