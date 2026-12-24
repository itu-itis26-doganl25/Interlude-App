import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { catalogueRoutes } from '../../src/features/catalogue/routes';
import type { AlbumDetail, Song } from '../../src/features/catalogue/api';
import { totalLength } from '../../src/features/catalogue/format';

import { CatalogueTestPlayer } from './CatalogueTestPlayer';
import { mockCatalogueAudio } from './mockCatalogueAudio';
import { usePlayer } from '../../src/features/player/PlayerContext';
import { roomPlayback } from '../../src/features/rooms/roomPlayback';

const radiohead = { id: 5, username: 'radiohead' };

function song(id: number, title: string, extra: Partial<Song> = {}): Song {
  return {
    id, title, artist: radiohead, album: 2, album_title: 'In Rainbows', track_number: id,
    genres: ['Electronic'], cover: null, duration_seconds: 240, is_published: true,
    like_count: 0, is_liked: false, created_at: '2026-11-28T17:40:12+03:00', ...extra,
  };
}

function album(extra: Partial<AlbumDetail> = {}): AlbumDetail {
  return {
    id: 2, title: 'In Rainbows', artist: radiohead, description: 'Seventh studio album.',
    cover: null, release_date: '2007-10-10', song_count: 3, created_at: '2026-11-28T17:00:00Z',
    songs: [song(1, '15 Step', { duration_seconds: 237 }), song(2, 'Bodysnatchers'), song(3, 'Nude', { duration_seconds: 255 })],
    ...extra,
  };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json' },
  });
}

function mockAlbum(data: AlbumDetail) {
  const mock = vi.fn(async (input: string) => (new URL(input, 'http://test').pathname === `/api/catalogue/albums/${data.id}/`
    ? json(data)
    : json({ error: { code: 'not_found', message: 'Not found.' } }, 404)));
  vi.stubGlobal('fetch', mock);
  return mock;
}

function PlaybackTestControls() {
  const player = usePlayer();
  return <>
    <button type="button" onClick={player.next}>Test next track</button>
    <button type="button" onClick={player.pause}>Test pause</button>
    <button type="button" onClick={player.play}>Test resume</button>
    <button type="button" onClick={() => player.playTracks([song(99, 'Outside this album', { album: null })])}>Test other song</button>
    <button type="button" onClick={() => roomPlayback.listen({ roomId: '1', roomName: 'Test room', song: null })}>Test enter room</button>
  </>;
}

function openAt(path: string, playbackControls = false) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <CatalogueTestPlayer>
        <Routes>{catalogueRoutes}</Routes>
        {playbackControls && <PlaybackTestControls />}
      </CatalogueTestPlayer>
    </MemoryRouter>
  );
}

/** The line under the album title: artist · year · songs · length. */
const meta = () => document.querySelector<HTMLElement>('.cat-hero-meta')!;

afterEach(() => {
  cleanup();
  roomPlayback.stopListening();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Album page (WBS-7.2)', () => {
  it('shows the album details', async () => {
    mockAlbum(album());
    openAt('/albums/2');

    expect(screen.getByRole('status')).toHaveTextContent('Loading album');
    expect(await screen.findByRole('heading', { name: 'In Rainbows', level: 1 })).toBeInTheDocument();
    expect(within(meta()).getByRole('link', { name: 'radiohead' })).toHaveAttribute('href', '/musicians/5');
    // 237 + 240 + 255 seconds = 12.2 minutes
    expect(meta()).toHaveTextContent('radiohead · 2007 · 3 songs · 12 min');
    expect(screen.getByText('Seventh studio album.')).toBeInTheDocument();
  });

  it('shows the cover, and the disc icon instead when the image cannot be loaded', async () => {
    mockAlbum(album({ cover: 'http://storage.test/covers/2.jpg' }));
    openAt('/albums/2');

    const cover = await screen.findByRole('img', { name: 'Cover of In Rainbows' });
    expect(cover).toHaveAttribute('src', 'http://storage.test/covers/2.jpg');
    fireEvent.error(cover);
    expect(screen.queryByRole('img', { name: 'Cover of In Rainbows' })).not.toBeInTheDocument();
    expect(document.querySelector('.cat-hero .cat-cover svg')).not.toBeNull();
  });

  it('lists the tracks in order with their numbers and links', async () => {
    mockAlbum(album());
    openAt('/albums/2');

    const list = await screen.findByRole('list', { name: 'Tracks' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows.map((row) => within(row).getAllByRole('link')[0].textContent)).toEqual(['15 Step', 'Bodysnatchers', 'Nude']);
    expect(rows.map((row) => row.querySelector('.cat-song-index')?.textContent)).toEqual(['1', '2', '3']);
    expect(within(rows[0]).getByRole('link', { name: '15 Step' })).toHaveAttribute('href', '/tracks/1');
    expect(within(rows[0]).getByText('3:57')).toBeInTheDocument();
    // The album name is the page itself, so rows don't repeat it.
    expect(within(list).queryByText('In Rainbows')).not.toBeInTheDocument();
  });

  it('keeps artwork on the left and track number between title and genre, falling back to the album cover', async () => {
    mockAlbum(album({ cover: 'http://storage.test/covers/album.jpg', songs: [
      song(1, 'Own cover', { cover: 'http://storage.test/covers/song.jpg' }),
      song(2, 'Album cover'),
    ] }));
    openAt('/albums/2');
    const rows = within(await screen.findByRole('list', { name: 'Tracks' })).getAllByRole('listitem');
    expect(rows[0].firstElementChild).toHaveClass('cover-link');
    expect(rows[0].querySelector('.cat-cover img')).toHaveAttribute('src', 'http://storage.test/covers/song.jpg');
    expect(rows[1].querySelector('.cat-cover img')).toHaveAttribute('src', 'http://storage.test/covers/album.jpg');
    for (const [position, row] of rows.entries()) {
      const number = row.querySelector('.cat-song-index');
      expect(number?.previousElementSibling).toHaveClass('cat-song-main');
      expect(number?.nextElementSibling).toHaveClass('cat-song-genre');
      expect(number).toHaveTextContent(String(position + 1));
    }
  });

  it('numbers tracks by position when they have no track number', async () => {
    mockAlbum(album({ songs: [song(7, 'Intro', { track_number: null }), song(8, 'Outro', { track_number: null })] }));
    openAt('/albums/2');

    const rows = within(await screen.findByRole('list', { name: 'Tracks' })).getAllByRole('listitem');
    expect(rows.map((row) => row.querySelector('.cat-song-index')?.textContent)).toEqual(['1', '2']);
  });

  it('marks the owner’s drafts in the track list', async () => {
    mockAlbum(album({ songs: [song(1, '15 Step'), song(2, 'Bodysnatchers', { is_published: false })] }));
    openAt('/albums/2');

    const rows = within(await screen.findByRole('list', { name: 'Tracks' })).getAllByRole('listitem');
    expect(within(rows[0]).queryByText('Draft')).not.toBeInTheDocument();
    expect(within(rows[1]).getByText('Draft')).toBeInTheDocument();
  });

  it('leaves out what the album does not have', async () => {
    mockAlbum(album({ description: '', release_date: null, songs: [song(1, 'Only song', { duration_seconds: null })] }));
    openAt('/albums/2');

    await screen.findByRole('heading', { name: 'In Rainbows' });
    expect(meta()).toHaveTextContent(/^radiohead · 1 song$/);
    expect(screen.queryByText('Seventh studio album.')).not.toBeInTheDocument();
  });

  it('says when an album has no published songs yet', async () => {
    mockAlbum(album({ songs: [], song_count: 0 }));
    openAt('/albums/2');

    expect(await screen.findByText('This album has no published songs yet.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: 'Tracks' })).not.toBeInTheDocument();
  });

  it('says the album is not found for unknown ids, without asking about impossible ones', async () => {
    const mock = mockAlbum(album());
    openAt('/albums/999');
    expect(await screen.findByRole('heading', { name: 'Album not found', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Browse albums' })).toHaveAttribute('href', '/catalogue?view=albums');
    cleanup();
    mock.mockClear();

    openAt('/albums/abc');
    expect(screen.getByRole('heading', { name: 'Album not found' })).toBeInTheDocument();
    expect(mock).not.toHaveBeenCalled();
  });

  it('shows an error with a retry when loading fails', async () => {
    let fail = true;
    vi.stubGlobal('fetch', vi.fn(async () => (fail
      ? json({ error: { code: 'server_error', message: 'Boom' } }, 500)
      : json(album()))));
    openAt('/albums/2');

    expect(await screen.findByRole('alert')).toHaveTextContent("We couldn't load this album.");
    fail = false;
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'In Rainbows', level: 1 })).toBeInTheDocument();
  });
});

describe('Saving an album to My library', () => {
  function mockAlbumAndLibrary(state: { saved: boolean; can_save: boolean }) {
    const library = vi.fn((init?: RequestInit) => {
      if (init?.method === 'POST') state.saved = true;
      if (init?.method === 'DELETE') state.saved = false;
      const write = init?.method === 'POST' || init?.method === 'DELETE';
      return json(write ? { saved: state.saved } : state, init?.method === 'POST' ? 201 : 200);
    });
    vi.stubGlobal('fetch', vi.fn(async (input: string, init?: RequestInit) => {
      const path = new URL(input, 'http://test').pathname;
      if (path === '/api/library/albums/2/') return library(init);
      return path === '/api/catalogue/albums/2/' ? json(album()) : json({}, 404);
    }));
    return library;
  }

  it('saves and unsaves the album', async () => {
    const library = mockAlbumAndLibrary({ saved: false, can_save: true });
    openAt('/albums/2');
    // Generous waits: this page is slow to render when the whole suite runs at once.
    const slow = { timeout: 4000 };

    fireEvent.click(await screen.findByRole('button', { name: 'Save to my library' }, slow));
    expect(await screen.findByRole('button', { name: 'Saved to my library' }, slow))
      .toHaveAttribute('aria-pressed', 'true');
    expect(library).toHaveBeenCalledWith(expect.objectContaining({ method: 'POST' }));

    fireEvent.click(screen.getByRole('button', { name: 'Saved to my library' }));
    expect(await screen.findByRole('button', { name: 'Save to my library' }, slow))
      .toHaveAttribute('aria-pressed', 'false');
  });

  it('shows an already saved album as saved', async () => {
    mockAlbumAndLibrary({ saved: true, can_save: true });
    openAt('/albums/2');
    expect(await screen.findByRole('button', { name: 'Saved to my library' })).toBeInTheDocument();
  });

  it('offers no save button when the server says no, or the check fails', async () => {
    const library = mockAlbumAndLibrary({ saved: false, can_save: false });
    openAt('/albums/2');
    await screen.findByRole('heading', { name: 'In Rainbows', level: 1 });
    await waitFor(() => expect(library).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /to my library/ })).not.toBeInTheDocument();
    cleanup();

    mockAlbum(album()); // the library call answers 404 (e.g. logged out: 401)
    openAt('/albums/2');
    await screen.findByRole('heading', { name: 'In Rainbows', level: 1 });
    expect(screen.queryByRole('button', { name: /to my library/ })).not.toBeInTheDocument();
  });
});

describe('totalLength', () => {
  it.each([
    [[237, 240, 255], '12 min'],
    [[20], '1 min'],
    [[3600, 300], '1 h 5 min'],
    [[null, 120], '2 min'],
    [[null], null],
    [[], null],
  ])('%j seconds is %s', (seconds, expected) => {
    expect(totalLength(seconds)).toBe(expected);
  });
});
describe('Album playback integration (WBS-8.2)', () => {
  it('plays published songs in order and appends the album to the queue', async () => {
    mockCatalogueAudio();

    mockAlbum(album({
      songs: [
        song(1, '15 Step'),
        song(2, 'Draft track', {
          is_published: false,
        }),
        song(3, 'Nude'),
      ],
    }));

    openAt('/albums/2');

    fireEvent.click(await screen.findByRole('button', {
      name: 'Play album',
    }));

    await waitFor(() =>
      expect(screen.getByTestId('playback-status'))
        .toHaveTextContent('playing'),
    );

    expect(screen.getByTestId('queue-ids').textContent)
      .toBe('1,3');

    expect(screen.getByTestId('current-track').textContent)
      .toBe('1');

    expect(screen.getByRole('button', {
      name: 'Play Draft track',
    })).toBeDisabled();

    fireEvent.click(screen.getByRole('button', {
      name: 'Add album to queue',
    }));

    expect(screen.getByTestId('queue-ids').textContent)
      .toBe('1,3,1,3');

    expect(screen.getByTestId('current-track').textContent)
      .toBe('1');

    expect(screen.getByTestId('playback-status'))
      .toHaveTextContent('playing');
  });

  it('highlights the playing song and synchronises pause, resume, next and other songs', async () => {
    mockCatalogueAudio();
    mockAlbum(album());
    openAt('/albums/2', true);

    const rows = within(await screen.findByRole('list', { name: 'Tracks' })).getAllByRole('listitem');
    fireEvent.click(screen.getByRole('button', { name: 'Play album' }));
    expect(await within(rows[0]).findByRole('button', { name: 'Pause 15 Step' })).toBeEnabled();
    expect(rows[0]).toHaveAttribute('aria-current', 'true');
    expect(rows[0]).toHaveClass('cat-song-row-current');
    expect(rows[0].querySelector('.cat-song-index svg')).not.toBeNull();
    expect(rows[0].querySelector('.cat-cover')).toBeInTheDocument();
    expect(rows[1]).not.toHaveAttribute('aria-current');
    expect(screen.getByRole('button', { name: 'Pause album' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Test pause' }));
    expect(within(rows[0]).getByRole('button', { name: 'Play 15 Step' })).toBeEnabled();
    expect(rows[0].querySelector('.cat-song-index')).toHaveTextContent('1');
    // Resume via the row; the album queue must not be replaced with a single song.
    fireEvent.click(within(rows[0]).getByRole('button', { name: 'Play 15 Step' }));
    expect(await within(rows[0]).findByRole('button', { name: 'Pause 15 Step' })).toBeEnabled();
    expect(screen.getByTestId('queue-ids')).toHaveTextContent('1,2,3');

    fireEvent.click(screen.getByRole('button', { name: 'Test next track' }));
    expect(await within(rows[1]).findByRole('button', { name: 'Pause Bodysnatchers' })).toBeEnabled();
    expect(rows[1]).toHaveAttribute('aria-current', 'true');
    expect(rows[0]).not.toHaveAttribute('aria-current');
    fireEvent.click(screen.getByRole('button', { name: 'Pause album' }));
    expect(screen.getByTestId('playback-status')).toHaveTextContent('paused');
    fireEvent.click(screen.getByRole('button', { name: 'Play album' }));
    expect(await within(rows[1]).findByRole('button', { name: 'Pause Bodysnatchers' })).toBeEnabled();
    expect(screen.getByTestId('current-track')).toHaveTextContent('2');

    fireEvent.click(screen.getByRole('button', { name: 'Test other song' }));
    await waitFor(() => expect(screen.getByTestId('current-track')).toHaveTextContent('99'));
    expect(rows.every((row) => !row.hasAttribute('aria-current'))).toBe(true);
    expect(screen.getByRole('button', { name: 'Play album' })).toBeEnabled();
  });

  it('marks an individually played album song and does not show personal playback in room mode', async () => {
    mockCatalogueAudio();
    mockAlbum(album());
    openAt('/albums/2', true);
    const rows = within(await screen.findByRole('list', { name: 'Tracks' })).getAllByRole('listitem');
    fireEvent.click(within(rows[2]).getByRole('button', { name: 'Play Nude' }));
    expect(await within(rows[2]).findByRole('button', { name: 'Pause Nude' })).toBeEnabled();
    expect(rows[2]).toHaveAttribute('aria-current', 'true');
    expect(screen.getByRole('button', { name: 'Pause album' })).toBeEnabled();

    fireEvent.click(within(rows[2]).getByRole('button', { name: 'Pause Nude' }));
    expect(screen.getByTestId('playback-status')).toHaveTextContent('paused');
    fireEvent.click(screen.getByRole('button', { name: 'Test resume' }));
    expect(await within(rows[2]).findByRole('button', { name: 'Pause Nude' })).toBeEnabled();

    fireEvent.click(screen.getByRole('button', { name: 'Test enter room' }));
    expect(rows[2]).not.toHaveAttribute('aria-current');
    expect(within(rows[2]).getByRole('button', { name: 'Play Nude' })).toBeEnabled();
    expect(screen.getByRole('button', { name: 'Play album' })).toBeEnabled();
  });

  it.each([
    { name: 'empty', songs: [] },
    {
      name: 'draft-only',
      songs: [
        song(1, 'Draft track', {
          is_published: false,
        }),
      ],
    },
  ])('disables album playback for a $name album', async ({ songs }) => {
    mockAlbum(album({
      songs,
      song_count: songs.length,
    }));

    openAt('/albums/2');

    expect(await screen.findByRole('button', {
      name: 'Play album',
    })).toBeDisabled();

    expect(screen.getByRole('button', {
      name: 'Add album to queue',
    })).toBeDisabled();

    expect(screen.getByTestId('queue-ids'))
      .toBeEmptyDOMElement();
  });
});
describe('Hearts and adding the album to a playlist', () => {
  const playlist = {
    id: 42, name: 'Study music', owner: { id: 7, username: 'listener' }, is_public: false,
    is_displayed: false, item_count: 0, created_at: '2026-12-05T10:00:00Z', updated_at: '2026-12-05T10:00:00Z',
  };

  function mockAll(addAlbum: () => Response = () => json({ added: [{ id: 1 }, { id: 2 }], skipped: 1 }, 201)) {
    const mock = vi.fn(async (input: string, init?: RequestInit) => {
      const path = new URL(input, 'http://test').pathname;
      if (path === '/api/catalogue/albums/2/') {
        return json(album({ songs: [song(1, '15 Step', { is_liked: true }), song(2, 'Bodysnatchers')] }));
      }
      if (path === '/api/catalogue/songs/2/like/') return json({ liked: true, like_count: 1 });
      if (path === '/api/playlists/42/albums/' && init?.method === 'POST') return addAlbum();
      if (path === '/api/playlists/') return json({ count: 1, next: null, previous: null, results: [playlist] });
      return json({ saved: false, can_save: false });
    });
    vi.stubGlobal('fetch', mock);
    return mock;
  }

  it('shows a heart on each track and likes a song from its row', async () => {
    const mock = mockAll();
    openAt('/albums/2');

    expect(await screen.findByRole('button', { name: 'Unlike 15 Step' }))
      .toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'Like Bodysnatchers' }));

    expect(await screen.findByRole('button', { name: 'Unlike Bodysnatchers' }))
      .toHaveAttribute('aria-pressed', 'true');
    expect(mock).toHaveBeenCalledWith(
      expect.stringContaining('/api/catalogue/songs/2/like/'),
      expect.objectContaining({ method: 'POST' }),
    );
  });

  it('goes back to unliked when liking fails', async () => {
    vi.stubGlobal('fetch', vi.fn(async (input: string) => {
      const path = new URL(input, 'http://test').pathname;
      if (path === '/api/catalogue/albums/2/') return json(album());
      if (path.endsWith('/like/')) return json({ error: { code: 'error', message: 'Down' } }, 500);
      return json({ saved: false, can_save: false });
    }));
    openAt('/albums/2');

    fireEvent.click(await screen.findByRole('button', { name: 'Like Nude' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Couldn’t update your like');
    expect(screen.getByRole('button', { name: 'Like Nude' })).toHaveAttribute('aria-pressed', 'false');
  });

  it('adds every song of the album to a chosen playlist', async () => {
    const mock = mockAll();
    openAt('/albums/2');

    fireEvent.click(await screen.findByRole('button', { name: 'Add album to playlist' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Study music' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add album' }));

    expect(await screen.findByRole('status')).toHaveTextContent('Added 2 songs; 1 already in the playlist.');
    const request = mock.mock.calls.find(([url]) => url.includes('/api/playlists/42/albums/'));
    expect(JSON.parse(String(request?.[1]?.body))).toEqual({ album: 2 });
  });

  it('says when the whole album is already in the playlist', async () => {
    mockAll(() => json({ added: [], skipped: 2 }));
    openAt('/albums/2');

    fireEvent.click(await screen.findByRole('button', { name: 'Add album to playlist' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'Study music' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add album' }));

    expect(await screen.findByRole('status'))
      .toHaveTextContent('All of this album’s songs are already in that playlist.');
  });
});
