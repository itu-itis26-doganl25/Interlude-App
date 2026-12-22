import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { SessionProvider } from '../../src/auth/SessionContext';

import { PlayerProvider } from '../../src/features/player/PlayerProvider';
import { usePlayer } from '../../src/features/player/PlayerContext';
import type { StreamResolver } from '../../src/features/player/types';

import { playlistRoutes } from '../../src/features/playlists/routes';
import { AddToPlaylist } from '../../src/features/playlists/AddToPlaylist';
import { PublicPlaylists } from '../../src/features/playlists/PublicPlaylists';
import { getPlayableSongIds } from '../../src/features/playlists/api';
import type { SavedAlbum, SavedArtistPlaylist, SavedPlaylist } from '../../src/features/library/api';
import type {
  Playlist,
  PlaylistDetail,
  PlaylistItem,
} from '../../src/features/playlists/api';

const playlist: Playlist = {
  id: 42,
  name: 'Study music',
  description: '',
  cover_url: null,
  owner: { id: 7, username: 'listener' },
  is_public: false,
  is_displayed: false,
  item_count: 2,
  created_at: '2026-12-05T10:00:00Z',
  updated_at: '2026-12-05T10:00:00Z',
};

const songItem: PlaylistItem = {
  id: 101,
  position: 0,
  song: {
    id: 11,
    title: 'Morning light',
    artist: { id: 9, username: 'artist' },
    duration_seconds: 185,
    is_liked: false,
  },
  is_playable: true,
  added_at: '2026-12-05T10:00:00Z',
};

const unavailableItem: PlaylistItem = {
  id: 102,
  position: 1,
  song: null,
  is_playable: false,
  added_at: '2026-12-05T10:00:00Z',
};

const detail: PlaylistDetail = {
  ...playlist,
  items: [songItem, unavailableItem],
};

function pageOf(
  results: Playlist[],
  next: string | null = null,
  previous: string | null = null,
) {
  return {
    count: results.length,
    next,
    previous,
    results,
  };
}

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

function noContent() {
  return new Response(null, { status: 204 });
}

/**
 * Library calls (/api/library/: saved playlists, the Save button) get their own
 * answers, so each test's handler only has to answer the playlist calls.
 * By default nothing is saved.
 */
type Handler = (url: string, init?: RequestInit) => Response;

/** The saved-albums and saved-playlists list calls (not the per-item status). */
const isLibraryList = (url: string, kind: 'albums' | 'playlists') =>
  url.includes(`/api/library/${kind}/?`);

/** GET /api/library/ (the overview "My library" loads). */
const isOverview = (url: string) => url.includes('/api/library/?');

function overviewOf({ liked = 0, playlists = [], albums = [], saved = [], allAbout = [], counts = {} }: {
  liked?: number;
  playlists?: Playlist[];
  albums?: SavedAlbum[];
  saved?: SavedPlaylist[];
  allAbout?: SavedArtistPlaylist[];
  counts?: Partial<Record<'playlists' | 'saved_albums' | 'saved_playlists', number>>;
} = {}) {
  return {
    liked_songs: { count: liked, results: [] },
    playlists: { count: counts.playlists ?? playlists.length, results: playlists },
    saved_albums: { count: counts.saved_albums ?? albums.length, results: albums },
    saved_playlists: { count: counts.saved_playlists ?? saved.length, results: saved },
    saved_artist_playlists: { count: allAbout.length, results: allAbout },
  };
}

const emptyLibrary: Handler = (url, init) => {
  if (isOverview(url)) return json(overviewOf());
  if (isLibraryList(url, 'albums') || isLibraryList(url, 'playlists')) return json(pageOf([]));
  if (init?.method === 'POST') return json({ saved: true }, 201);
  if (init?.method === 'DELETE') return json({ saved: false });
  return json({ saved: false, can_save: true });
};

function mockFetch(handler: Handler, library: Handler = emptyLibrary) {
  const mock = vi.fn(async (url: string, init?: RequestInit) =>
    url.includes('/api/library/') ? library(url, init) : handler(url, init),
  );

  vi.stubGlobal('fetch', mock);
  return mock;
}

const testStreamResolver = vi.fn<StreamResolver>(
  async (id) => `https://example.test/audio/${id}`,
);

function PlayerProbe() {
  const player = usePlayer();

  return (
    <div hidden>
      <span data-testid="queue-ids">
        {player.queue.tracks.map((track) => track.id).join(',')}
      </span>
      <span data-testid="current-track">
        {player.track?.id ?? ''}
      </span>
      <span data-testid="playback-status">
        {player.status}
      </span>
    </div>
  );
}

function openAt(path: string, userId = '7') {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <SessionProvider
        initialValue={{
          status: 'authenticated',
          role: 'listener',
          userId,
        }}
      >
        <PlayerProvider resolveStream={testStreamResolver}>
          <Routes>{playlistRoutes}</Routes>
          <PlayerProbe />
        </PlayerProvider>
      </SessionProvider>
    </MemoryRouter>,
  );
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  testStreamResolver.mockClear();
});

describe('Playlist integration (FR-47, FR-48)', () => {
  it('creates a hidden playlist and opens its details', async () => {
    const mock = mockFetch((url, init) => {
      if (init?.method === 'POST') {
        return json({
          ...playlist,
          name: 'New playlist',
          item_count: 0,
        }, 201);
      }

      if (url.includes('/playlists/42/')) {
        return json({
          ...detail,
          name: 'New playlist',
          items: [],
          item_count: 0,
        });
      }

      return json(pageOf([]));
    });

    openAt('/playlists');

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'New playlist' }));

    const dialog = screen.getByRole('dialog', { name: 'Create a playlist' });
    const input = within(dialog).getByRole('textbox', { name: 'Playlist name' });
    expect(input).toHaveFocus();
    expect(within(dialog).getByRole('button', { name: 'Create' })).toBeDisabled();

    fireEvent.change(input, { target: { value: 'New playlist' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));

    expect(
      await screen.findByRole('heading', { name: 'New playlist' }),
    ).toBeInTheDocument();

    const request = mock.mock.calls.find(
      ([, init]) => init?.method === 'POST',
    );

    expect(JSON.parse(String(request?.[1]?.body))).toEqual({
      name: 'New playlist',
      is_public: false,
      is_displayed: false,
    });
  });

  it('closes the create pop-up with Cancel, ×, Esc or a click outside', async () => {
    const mock = mockFetch(() => json(pageOf([])));
    openAt('/playlists');
    const opener = screen.getByRole('button', { name: 'New playlist' });

    fireEvent.click(opener);
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();

    fireEvent.click(opener);
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(opener);
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(opener);
    fireEvent.mouseDown(document.querySelector('.playlist-dialog-backdrop')!);
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    // Clicking inside the pop-up keeps it open.
    fireEvent.click(opener);
    fireEvent.mouseDown(screen.getByRole('dialog'));
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    expect(mock.mock.calls.some(([, init]) => init?.method === 'POST')).toBe(false);
  });

  it('keeps the pop-up open with the error when creating fails', async () => {
    mockFetch((_url, init) => (init?.method === 'POST'
      ? json({ error: { code: 'validation_error', message: 'name: Invalid' } }, 400)
      : json(pageOf([]))));
    openAt('/playlists');

    fireEvent.click(screen.getByRole('button', { name: 'New playlist' }));
    const dialog = screen.getByRole('dialog');
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Playlist name' }), { target: { value: 'Mix' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Create' }));

    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Invalid playlist name');
    expect(within(dialog).getByRole('textbox', { name: 'Playlist name' })).toHaveValue('Mix');
  });

  it('shows playlist tracks and unavailable songs', async () => {
    mockFetch(() => json(detail));

    openAt('/playlists/42');

    expect(
      await screen.findByText('Morning light'),
    ).toBeInTheDocument();

    expect(
      screen.getByText('Unavailable song'),
    ).toBeInTheDocument();

    expect(screen.getByText('3:05')).toBeInTheDocument();
  });

  it('says an empty playlist is empty only once', async () => {
    mockFetch(() => json({ ...detail, items: [], item_count: 0 }));

    openAt('/playlists/42');

    expect(await screen.findByText('No songs in this playlist yet.')).toBeInTheDocument();
    expect(screen.queryByText('No playable songs in this playlist.')).not.toBeInTheDocument();
  });

  it('renames an owned playlist from Edit details', async () => {
    const mock = mockFetch((_url, init) => {
      if (init?.method === 'PATCH') {
        return json({ ...playlist, name: 'Focus music' });
      }

      return json(detail);
    });

    openAt('/playlists/42');

    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }));

    const dialog = screen.getByRole('dialog', { name: 'Edit details' });
    const input = within(dialog).getByRole('textbox', { name: 'Playlist name' });
    expect(input).toHaveValue('Study music');
    // Saving the same name again is pointless, so Save waits for a change.
    expect(within(dialog).getByRole('button', { name: 'Save' })).toBeDisabled();

    fireEvent.change(input, { target: { value: 'Focus music' } });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    expect(
      await screen.findByRole('heading', { name: 'Focus music', level: 1 }),
    ).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    const request = mock.mock.calls.find(
      ([, init]) => init?.method === 'PATCH',
    );

    expect(JSON.parse(String(request?.[1]?.body))).toEqual({
      name: 'Focus music',
    });
  });

  it('adds a description and a cover picture from Edit details', async () => {
    URL.createObjectURL = vi.fn(() => 'blob:preview');
    URL.revokeObjectURL = vi.fn();
    const mock = mockFetch((_url, init) => {
      if (init?.method === 'PATCH') {
        return json({
          ...playlist,
          description: 'Late nights',
          cover_url: 'http://media.test/cover.png',
        });
      }
      return json(detail);
    });

    openAt('/playlists/42');

    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit details' });
    fireEvent.change(within(dialog).getByRole('textbox', { name: 'Description' }), {
      target: { value: '  Late nights  ' },
    });
    const file = new File(['png'], 'cover.png', { type: 'image/png' });
    fireEvent.change(within(dialog).getByLabelText('Cover picture'), {
      target: { files: [file] },
    });
    expect(within(dialog).getByRole('button', { name: 'Remove cover' })).toBeInTheDocument();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(screen.getByText('Late nights')).toHaveClass('playlist-description');

    const request = mock.mock.calls.find(([, init]) => init?.method === 'PATCH');
    const body = request?.[1]?.body;
    expect(body).toBeInstanceOf(FormData);
    expect((body as FormData).get('description')).toBe('Late nights');
    expect((body as FormData).get('cover')).toBeInstanceOf(File);
    expect((body as FormData).has('name')).toBe(false);
  });

  it('removes the cover picture', async () => {
    const withCover = { ...detail, cover_url: 'http://media.test/cover.png' };
    const mock = mockFetch((_url, init) => (init?.method === 'PATCH'
      ? json({ ...playlist, cover_url: null })
      : json(withCover)));

    openAt('/playlists/42');

    fireEvent.click(await screen.findByRole('button', { name: 'Edit details' }));
    const dialog = screen.getByRole('dialog', { name: 'Edit details' });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Remove cover' }));
    fireEvent.click(within(dialog).getByRole('button', { name: 'Save' }));

    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const request = mock.mock.calls.find(([, init]) => init?.method === 'PATCH');
    expect(JSON.parse(String(request?.[1]?.body))).toEqual({ remove_cover: true });
  });

  it('makes a playlist public, then shows it on the profile', async () => {
    let current = { ...detail };
    const mock = mockFetch((_url, init) => {
      if (init?.method === 'PATCH') {
        const changes = JSON.parse(String(init.body));
        current = { ...current, ...changes };
        return json({ ...playlist, is_public: current.is_public, is_displayed: current.is_displayed });
      }
      return json(current);
    });

    openAt('/playlists/42');

    const publicBox = await screen.findByRole('checkbox', { name: 'Public' });
    const profileBox = screen.getByRole('checkbox', { name: 'Show on my profile' });
    expect(publicBox).not.toBeChecked();
    // A private playlist cannot be shown on the profile.
    expect(profileBox).toBeDisabled();

    fireEvent.click(publicBox);
    await waitFor(() => expect(publicBox).toBeChecked());
    expect(profileBox).toBeEnabled();
    expect(profileBox).not.toBeChecked();

    fireEvent.click(profileBox);
    await waitFor(() => expect(profileBox).toBeChecked());

    const bodies = mock.mock.calls
      .filter(([, init]) => init?.method === 'PATCH')
      .map(([, init]) => JSON.parse(String(init?.body)));
    expect(bodies).toEqual([{ is_public: true }, { is_displayed: true }]);
  });

  it('making a playlist private also unticks Show on my profile', async () => {
    mockFetch((_url, init) => (init?.method === 'PATCH'
      // The server takes it off the profile too.
      ? json({ ...playlist, is_public: false, is_displayed: false })
      : json({ ...detail, is_public: true, is_displayed: true })));

    openAt('/playlists/42');

    const publicBox = await screen.findByRole('checkbox', { name: 'Public' });
    const profileBox = screen.getByRole('checkbox', { name: 'Show on my profile' });
    expect(profileBox).toBeChecked();

    fireEvent.click(publicBox);
    await waitFor(() => expect(publicBox).not.toBeChecked());
    expect(profileBox).not.toBeChecked();
    expect(profileBox).toBeDisabled();
  });

  it('removes songs using playlist item IDs', async () => {
    let removed = false;

    const mock = mockFetch((_url, init) => {
      if (init?.method === 'DELETE') {
        removed = true;
        return noContent();
      }

      return json(removed ? {
        ...detail,
        items: [unavailableItem],
        item_count: 1,
      } : detail);
    });

    openAt('/playlists/42');

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Remove playlist item 101',
      }),
    );

    await waitFor(() => {
      expect(screen.queryByText('Morning light'))
        .not.toBeInTheDocument();
      expect(screen.getByText('Unavailable song'))
        .toBeInTheDocument();
    });

    expect(mock.mock.calls.some(
      ([url, init]) =>
        url.endsWith('/playlists/42/items/101/') &&
        init?.method === 'DELETE',
    )).toBe(true);
  });

  it('deletes a playlist after confirmation', async () => {
    const mock = mockFetch((url, init) => {
      if (init?.method === 'DELETE') {
        return noContent();
      }

      if (url.includes('/playlists/42/')) {
        return json(detail);
      }

      return json(pageOf([]));
    });

    openAt('/playlists/42');

    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));

    const dialog = screen.getByRole('dialog', { name: 'Delete playlist?' });
    expect(dialog).toHaveTextContent('“Study music” will be deleted permanently.');
    expect(within(dialog).getByRole('button', { name: 'Cancel' })).toHaveFocus();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Delete' }));

    expect(
      await screen.findByRole('heading', { name: 'My library' }),
    ).toBeInTheDocument();

    expect(mock.mock.calls.some(
      ([url, init]) =>
        url.endsWith('/playlists/42/') &&
        init?.method === 'DELETE',
    )).toBe(true);
  });

  it('cancelling the delete pop-up keeps the playlist', async () => {
    const mock = mockFetch(() => json(detail));
    openAt('/playlists/42');

    fireEvent.click(await screen.findByRole('button', { name: 'Delete' }));
    fireEvent.click(screen.getByRole('button', { name: 'Cancel' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Study music', level: 1 })).toBeInTheDocument();
    expect(mock.mock.calls.some(([, init]) => init?.method === 'DELETE')).toBe(false);
  });

  it('searches the catalogue and adds a song to the playlist', async () => {
    let items = [songItem];
    const catalogueSong = (id: number, title: string) => ({
      id, title, artist: { id: 9, username: 'artist' }, album: null, album_title: null,
      track_number: null, genre: '', cover: null, duration_seconds: 200, is_published: true,
      like_count: 0, is_liked: false, created_at: '2026-12-01T10:00:00Z',
    });
    const mock = mockFetch((url, init) => {
      if (url.includes('/api/catalogue/songs/')) {
        return json({
          count: 2, next: null, previous: null,
          results: [catalogueSong(11, 'Morning light'), catalogueSong(12, 'Night light')],
        });
      }
      if (url.endsWith('/playlists/42/items/') && init?.method === 'POST') {
        items = [...items, { ...songItem, id: 103, position: 1, song: { ...songItem.song!, id: 12, title: 'Night light' } }];
        return json(items[1], 201);
      }
      return json({ ...detail, items, item_count: items.length });
    });

    openAt('/playlists/42');

    // A button under the songs opens the pop-up, with the search box focused.
    expect(screen.queryByRole('searchbox', { name: 'Search songs to add' })).not.toBeInTheDocument();
    fireEvent.click(await screen.findByRole('button', { name: 'Add songs' }));
    const dialog = screen.getByRole('dialog', { name: 'Add songs' });
    const search = within(dialog).getByRole('searchbox', { name: 'Search songs to add' });
    expect(search).toHaveFocus();
    fireEvent.change(search, { target: { value: 'light' } });

    const results = await screen.findByRole('list', { name: 'Search results' });
    // Already in the playlist: shown as added, not addable again by accident.
    expect(within(results).getByRole('button', { name: 'Morning light is in this playlist' }))
      .toBeDisabled();
    expect(mock.mock.calls.find(([url]) => url.includes('/api/catalogue/songs/'))?.[0])
      .toContain('search=light');

    fireEvent.click(within(results).getByRole('button', { name: 'Add Night light' }));

    // The pop-up closes and the playlist shows the new song.
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    expect(await screen.findByText('Night light')).toBeInTheDocument();
    const post = mock.mock.calls.find(([, init]) => init?.method === 'POST');
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ song: 12 });
    expect(await screen.findByText('2 songs · 2 playable')).toBeInTheDocument();
  });

  it('says when no song matches the search', async () => {
    mockFetch((url) => (url.includes('/api/catalogue/songs/')
      ? json({ count: 0, next: null, previous: null, results: [] })
      : json(detail)));

    openAt('/playlists/42');
    fireEvent.click(await screen.findByRole('button', { name: 'Add songs' }));

    fireEvent.change(
      screen.getByRole('searchbox', { name: 'Search songs to add' }),
      { target: { value: 'zzz' } },
    );
    expect(await screen.findByText('No songs match “zzz”.')).toBeInTheDocument();
  });

  it('links each song, its artist and the playlist creator', async () => {
    mockFetch(() => json({ ...detail, is_public: true }));
    openAt('/playlists/42', '99');

    expect(await screen.findByRole('link', { name: 'Morning light' })).toHaveAttribute('href', '/tracks/11');
    expect(screen.getByRole('link', { name: 'artist' })).toHaveAttribute('href', '/musicians/9');
    expect(screen.getByRole('link', { name: 'listener' })).toHaveAttribute('href', '/users/7');
  });

  it('links your own playlist to your profile', async () => {
    mockFetch(() => json(detail));
    openAt('/playlists/42');
    expect(await screen.findByRole('link', { name: 'listener' })).toHaveAttribute('href', '/profile');
  });

  it('closes the Add songs pop-up with ×', async () => {
    mockFetch(() => json(detail));
    openAt('/playlists/42');

    fireEvent.click(await screen.findByRole('button', { name: 'Add songs' }));
    fireEvent.click(within(screen.getByRole('dialog', { name: 'Add songs' }))
      .getByRole('button', { name: 'Close' }));

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('hides management controls from other users', async () => {
    mockFetch(() => json({
      ...detail,
      is_displayed: true,
    }));

    openAt('/playlists/42', '99');

    await screen.findByRole('heading', { name: 'Study music' });

    expect(
      screen.queryByRole('button', { name: 'Edit details' }),
    ).not.toBeInTheDocument();

    expect(
      screen.queryByRole('checkbox', {
        name: 'Show on my profile',
      }),
    ).not.toBeInTheDocument();

    expect(
      screen.queryByRole('button', { name: 'Delete' }),
    ).not.toBeInTheDocument();

    expect(
      screen.queryByRole('button', { name: 'Add songs' }),
    ).not.toBeInTheDocument();

    expect(
      screen.queryByRole('button', {
        name: 'Remove playlist item 101',
      }),
    ).not.toBeInTheDocument();
  });

  it('adds a song through the reusable playlist picker', async () => {
    const mock = mockFetch((_url, init) => {
      if (init?.method === 'POST') {
        return json(songItem, 201);
      }

      return json(pageOf([playlist]));
    });

    render(
      <MemoryRouter>
        <AddToPlaylist songId={11} />
      </MemoryRouter>,
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Add to playlist' }),
    );

    fireEvent.click(await screen.findByRole('radio', { name: 'Study music' }));

    fireEvent.click(
      screen.getByRole('button', { name: 'Add song' }),
    );

    expect(
      await screen.findByText('Song added to playlist.'),
    ).toBeInTheDocument();

    const request = mock.mock.calls.find(
      ([, init]) => init?.method === 'POST',
    );

    expect(request?.[0]).toContain('/playlists/42/items/');
    expect(JSON.parse(String(request?.[1]?.body))).toEqual({
      song: 11,
    });
  });

  it("saves and unsaves someone else's playlist", async () => {
    let saved = false;
    const library = vi.fn((_url: string, init?: RequestInit) => {
      if (init?.method === 'POST') saved = true;
      if (init?.method === 'DELETE') saved = false;
      return json({ saved, can_save: true }, init?.method === 'POST' ? 201 : 200);
    });
    mockFetch(() => json({ ...detail, is_public: true, is_displayed: true }), library);

    openAt('/playlists/42', '99');

    fireEvent.click(await screen.findByRole('button', { name: 'Save to my library' }));
    expect(await screen.findByRole('button', { name: 'Saved to my library' }))
      .toHaveAttribute('aria-pressed', 'true');
    expect(library.mock.calls.some(
      ([url, init]) => url.endsWith('/api/library/playlists/42/') && init?.method === 'POST',
    )).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Saved to my library' }));
    expect(await screen.findByRole('button', { name: 'Save to my library' }))
      .toHaveAttribute('aria-pressed', 'false');
  });

  it('shows an already saved playlist as saved', async () => {
    mockFetch(
      () => json({ ...detail, is_public: true, is_displayed: true }),
      () => json({ saved: true, can_save: true }),
    );

    openAt('/playlists/42', '99');

    expect(await screen.findByRole('button', { name: 'Saved to my library' })).toBeInTheDocument();
  });

  it('hides the save button when the server says it cannot be saved', async () => {
    // E.g. your own playlist while the page cannot tell (dev preview session).
    const library = vi.fn(() => json({ saved: false, can_save: false }));
    mockFetch(() => json({ ...detail, is_public: true, is_displayed: true }), library);

    openAt('/playlists/42', '99');

    await screen.findByRole('heading', { name: 'Study music' });
    await waitFor(() => expect(library).toHaveBeenCalled());
    expect(screen.queryByRole('button', { name: /to my library/ })).not.toBeInTheDocument();
  });

  it('offers no save button on your own playlist', async () => {
    const mock = mockFetch(() => json(detail));

    openAt('/playlists/42');

    await screen.findByRole('heading', { name: 'Study music' });
    expect(screen.queryByRole('button', { name: /to my library/ })).not.toBeInTheDocument();
    expect(mock.mock.calls.some(([url]) => url.includes('/api/library/'))).toBe(false);
  });

  it('loads displayed playlists for a public profile', async () => {
    const mock = mockFetch(() => json(pageOf([
      { ...playlist, is_public: true, is_displayed: true },
    ])));

    render(
      <MemoryRouter>
        <PublicPlaylists userId={7} />
      </MemoryRouter>,
    );

    expect(
      await screen.findByText('Study music'),
    ).toBeInTheDocument();

    expect(mock.mock.calls.some(
      ([url]) => url.includes('/playlists/users/7/'),
    )).toBe(true);
  });

  it('shows one row of a profile\'s playlists and all of them behind "More"', async () => {
    const shown = Array.from({ length: 23 }, (_, i) => ({
      ...playlist, id: i + 1, name: `List ${i + 1}`, is_public: true, is_displayed: true,
    }));
    // The API gives 20 per page unless asked for more; here at most 10, to cross a page.
    mockFetch((url) => {
      const query = new URL(url, 'http://test').searchParams;
      const page = Number(query.get('page'));
      const size = Math.min(Number(query.get('page_size') ?? 10), 10);
      return json({
        count: shown.length,
        next: page * size < shown.length ? 'next' : null,
        previous: null,
        results: shown.slice((page - 1) * size, page * size),
      });
    });
    render(<MemoryRouter><PublicPlaylists userId={7} /></MemoryRouter>);

    // Nothing is laid out in tests, so the row has the default five.
    expect(await screen.findAllByRole('link', { name: /^List/ })).toHaveLength(5);
    expect(screen.queryByRole('button', { name: 'Next' })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'More public playlists' }));

    const dialog = within(screen.getByRole('dialog', { name: 'Public playlists' }));
    expect(await dialog.findAllByRole('link')).toHaveLength(23);
  });

  it('leaves the section out when someone else shows no playlists', async () => {
    const mock = mockFetch(() => json(pageOf([])));
    const { container, rerender } = render(<MemoryRouter><PublicPlaylists userId={7} /></MemoryRouter>);
    await waitFor(() => expect(mock).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();

    rerender(<MemoryRouter><PublicPlaylists userId={8} isMe /></MemoryRouter>);
    expect(await screen.findByText('No public playlists yet.')).toBeInTheDocument();
  });

  it('preserves queue order and duplicates, skipping unavailable items', () => {
    const items: PlaylistItem[] = [
      { ...songItem, id: 104, position: 3 },
      unavailableItem,
      songItem,
      {
        ...songItem,
        id: 103,
        position: 2,
        song: { ...songItem.song!, id: 12 },
      },
    ];

    expect(getPlayableSongIds(items)).toEqual([11, 12, 11]);
  });

  it('rejects an invalid playlist ID without an API request', () => {
    const mock = mockFetch(() => json(detail));

    openAt('/playlists/invalid');

    expect(
      screen.getByRole('heading', { name: 'Playlist not found' }),
    ).toBeInTheDocument();

    expect(mock).not.toHaveBeenCalled();
  });
});

describe('My library grid', () => {
  const album = (id: number, title: string, savedAt: string): SavedAlbum => ({
    id, title, artist: { id: 5, username: 'radiohead' }, description: '', cover: null,
    release_date: '2007-10-10', song_count: 10, created_at: '2026-11-28T17:00:00Z', saved_at: savedAt,
  });
  const saved = (id: number, name: string, savedAt: string): SavedPlaylist => ({
    ...playlist, id, name, owner: { id: 8, username: 'mert' }, is_public: true,
    item_count: 3, saved_at: savedAt,
  });

  const cardTitles = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);

  it('shows Liked songs, own playlists, then saved albums and playlists, newest save first', async () => {
    const library = vi.fn<(url: string) => Response>(() => json(overviewOf({
      playlists: [playlist, { ...playlist, id: 43, name: 'Second own' }],
      albums: [album(2, 'Old album', '2026-12-01T10:00:00Z'), album(3, 'New album', '2026-12-09T10:00:00Z')],
      saved: [saved(50, 'Middle saved', '2026-12-05T10:00:00Z')],
    })));
    mockFetch(() => json({}), library);

    openAt('/playlists');

    const grid = await screen.findByRole('list', { name: 'Your library' });
    expect(within(grid).getAllByRole('listitem')).toHaveLength(6);
    expect(cardTitles()).toEqual([
      'Liked songs', 'Study music', 'Second own', 'New album', 'Middle saved', 'Old album',
    ]);
    // One request for the whole page.
    expect(library).toHaveBeenCalledTimes(1);
    expect(library.mock.calls[0][0]).toContain('/api/library/?limit=10');
  });

  it('says what each card is', async () => {
    mockFetch(() => json({}), () => json(overviewOf({
      playlists: [
        { ...playlist, id: 1, name: 'A' },
        { ...playlist, id: 2, name: 'B', is_public: true },
        { ...playlist, id: 3, name: 'C', is_public: true, is_displayed: true },
      ],
      albums: [album(2, 'In Rainbows', '2026-12-09T10:00:00Z')],
      saved: [saved(50, 'Road trip', '2026-12-05T10:00:00Z')],
    })));

    openAt('/playlists');

    await screen.findByText('Public · on your profile');
    // Playlist A and the Liked songs card.
    expect(screen.getAllByText('Private')).toHaveLength(2);
    expect(screen.getByText('Public')).toBeInTheDocument();
    expect(screen.getAllByText('Playlist · 2 songs')).toHaveLength(3);
    expect(screen.getByText('Album · radiohead')).toBeInTheDocument();
    expect(screen.getByText('Playlist · by mert')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /In Rainbows/ })).toHaveAttribute('href', '/albums/2');
    expect(screen.getByRole('link', { name: /Road trip/ })).toHaveAttribute('href', '/playlists/50');
  });

  it('always shows a private Liked songs card first', async () => {
    mockFetch(() => json({}), () => json(overviewOf({ liked: 12, playlists: [playlist] })));
    openAt('/playlists');

    const card = await screen.findByRole('link', { name: /Liked songs/ });
    expect(card).toHaveAttribute('href', '/playlists/liked');
    expect(card).toHaveTextContent('Playlist · 12 songs');
    expect(card).toHaveTextContent('Private');
  });

  it('explains how to fill an otherwise empty library', async () => {
    mockFetch(() => json({}));
    openAt('/playlists');
    expect(await screen.findByRole('link', { name: /Liked songs/ })).toHaveTextContent('0 songs');
    expect(screen.getByText(/Choose “New playlist” to make one/)).toBeInTheDocument();
  });

  it('shows saved "All about" playlists among the saved playlists', async () => {
    mockFetch(() => json({}), () => json(overviewOf({
      albums: [album(2, 'Old album', '2026-12-01T10:00:00Z')],
      allAbout: [{
        id: 5, song_count: 12, saved_at: '2026-12-09T10:00:00Z',
        artist: { id: 5, username: 'radiohead', display_name: 'Radiohead', avatar_url: null, role: 'musician' },
      }],
    })));
    openAt('/playlists');

    const card = await screen.findByRole('link', { name: /All about Radiohead/ });
    expect(card).toHaveAttribute('href', '/musicians/5/songs');
    expect(card).toHaveTextContent('by Interlude');
    expect(cardTitles()).toEqual(['Liked songs', 'All about Radiohead', 'Old album']);
    // No picture: a coloured placeholder, like songs and albums.
    expect(card.querySelector('.playlist-art')).toHaveClass('cover-empty', 'grad-cut-0');

    fireEvent.click(screen.getByRole('button', { name: 'Albums' }));
    expect(cardTitles()).toEqual(['Old album']);
    fireEvent.click(screen.getByRole('button', { name: 'Saved' }));
    expect(cardTitles()).toEqual(['All about Radiohead', 'Old album']);
  });

  it('Show more loads the next 10 of each type', async () => {
    const own = (id: number) => ({ ...playlist, id, name: `Own ${id}` });
    const albumNo = (id: number) => album(id, `Album ${id}`, `2026-12-${String(20 - id).padStart(2, '0')}T10:00:00Z`);
    const library = vi.fn<(url: string) => Response>((url) => (url.includes('/api/library/albums/?')
      ? json({ count: 11, next: null, previous: null, results: [albumNo(11)] })
      : json(overviewOf({
        playlists: Array.from({ length: 10 }, (_, i) => own(i + 1)),
        albums: Array.from({ length: 10 }, (_, i) => albumNo(i + 1)),
        counts: { playlists: 12, saved_albums: 11 },
      }))));
    const playlists = vi.fn<(url: string) => Response>(() => json({
      count: 12, next: null, previous: null, results: [own(11), own(12)],
    }));
    mockFetch(playlists, library);
    openAt('/playlists');

    const grid = await screen.findByRole('list', { name: 'Your library' });
    expect(within(grid).getAllByRole('listitem')).toHaveLength(21); // liked + 10 + 10

    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));

    expect(await screen.findByRole('heading', { name: 'Own 12' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Album 11' })).toBeInTheDocument();
    expect(within(grid).getAllByRole('listitem')).toHaveLength(24);
    expect(playlists.mock.calls[0][0]).toContain('/api/playlists/?page=2&page_size=10');
    expect(library.mock.calls.map(([url]) => url))
      .toContainEqual(expect.stringContaining('/api/library/albums/?page=2&page_size=10'));
    // Everything is loaded now: no more button.
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  });

  it('Show more loads only the types the filter shows', async () => {
    const library = vi.fn<(url: string) => Response>((url) => (url.includes('/api/library/albums/?')
      ? json({ count: 11, next: null, previous: null, results: [] })
      : json(overviewOf({ playlists: [playlist], counts: { playlists: 12, saved_albums: 11 } }))));
    const playlists = vi.fn<(url: string) => Response>(() => json(pageOf([])));
    mockFetch(playlists, library);
    openAt('/playlists');

    await screen.findByRole('list', { name: 'Your library' });
    fireEvent.click(screen.getByRole('button', { name: 'Albums' }));
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));

    await waitFor(() => expect(library).toHaveBeenCalledTimes(2));
    expect(library.mock.calls[1][0]).toContain('/api/library/albums/');
    expect(playlists).not.toHaveBeenCalled();
  });

  it('offers no Show more when everything fits', async () => {
    mockFetch(() => json({}), () => json(overviewOf({ playlists: [playlist] })));
    openAt('/playlists');
    await screen.findByRole('list', { name: 'Your library' });
    expect(screen.queryByRole('button', { name: 'Show more' })).not.toBeInTheDocument();
  });

  it('handles an API error and allows retry', async () => {
    let attempts = 0;
    mockFetch(() => json({}), () => {
      attempts += 1;
      return attempts === 1
        ? json({ detail: 'Server error' }, 500)
        : json(overviewOf({ playlists: [playlist] }));
    });

    openAt('/playlists');

    expect(await screen.findByRole('alert')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Study music')).toBeInTheDocument();
  });

  it('reloads with Refresh', async () => {
    const library = vi.fn(() => json(overviewOf({ playlists: [playlist] })));
    mockFetch(() => json({}), library);

    openAt('/playlists');
    await screen.findByText('Study music');
    fireEvent.click(screen.getByRole('button', { name: 'Refresh' }));

    await waitFor(() => expect(library).toHaveBeenCalledTimes(2));
  });
});

describe('Liked songs page', () => {
  const liked = (id: number, title: string, extra = {}) => ({
    id, title, artist: { id: 9, username: 'artist' }, album: null, album_title: null,
    track_number: null, genre: '', cover: null, duration_seconds: 185, is_published: true,
    like_count: 1, is_liked: true, created_at: '2026-12-01T10:00:00Z', ...extra,
  });

  function mockLiked(songs: ReturnType<typeof liked>[]) {
    let current = [...songs];
    return mockFetch((url, init) => {
      const match = url.match(/\/api\/catalogue\/songs\/(\d+)\/like\/$/);
      if (match && init?.method === 'DELETE') {
        current = current.filter((song) => song.id !== Number(match[1]));
        return json({ liked: false, like_count: 0 });
      }
      if (url.includes('/api/catalogue/songs/liked/')) {
        return json({ count: current.length, next: null, previous: null, results: current });
      }
      return json({}, 404);
    });
  }

  it('lists liked songs as a private playlist, not as a playlist id', async () => {
    const mock = mockLiked([liked(11, 'Morning light'), liked(12, 'Night light')]);
    openAt('/playlists/liked');

    expect(await screen.findByRole('heading', { name: 'Liked songs', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('Private · only you can see it')).toBeInTheDocument();
    expect(await screen.findByText('2 songs')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Liked songs' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(2);
    expect(within(list).getByRole('link', { name: 'Morning light' })).toHaveAttribute('href', '/tracks/11');
    // Never asked for as a playlist.
    expect(mock.mock.calls.some(([url]) => url.includes('/api/playlists/'))).toBe(false);
    expect(mock.mock.calls[0][0]).toContain('page_size=100');
  });

  it('removing a song unlikes it', async () => {
    const mock = mockLiked([liked(11, 'Morning light'), liked(12, 'Night light')]);
    openAt('/playlists/liked');

    fireEvent.click(await screen.findByRole('button', { name: 'Remove Morning light' }));

    await waitFor(() => expect(screen.queryByText('Morning light')).not.toBeInTheDocument());
    expect(screen.getByText('1 song')).toBeInTheDocument();
    expect(mock.mock.calls.some(
      ([url, init]) => url.endsWith('/api/catalogue/songs/11/like/') && init?.method === 'DELETE',
    )).toBe(true);
  });

  it('plays the published liked songs in order', async () => {
    mockLiked([liked(11, 'Morning light'), liked(13, 'My draft', { is_published: false }), liked(12, 'Night light')]);
    openAt('/playlists/liked');

    fireEvent.click(await screen.findByRole('button', { name: 'Play all' }));

    await waitFor(() => expect(screen.getByTestId('queue-ids')).toHaveTextContent('11,12'));
  });

  it('says when there are no liked songs', async () => {
    mockLiked([]);
    openAt('/playlists/liked');
    expect(await screen.findByText('No liked songs yet')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Play all' })).toBeDisabled();
  });
});

describe('Playlist-to-player integration (WBS-8.2 / WBS-8.4)', () => {
  class MockPlaylistAudio extends EventTarget {
    src = '';
    preload = '';
    currentTime = 0;
    duration = 185;
    volume = 1;
    muted = false;
    ended = false;

    async play() {
      this.dispatchEvent(new Event('playing'));
    }

    pause() {
      this.dispatchEvent(new Event('pause'));
    }

    load() {}

    removeAttribute(attribute: string) {
      if (attribute === 'src') this.src = '';
    }
  }

  it('loads playable playlist songs in queue order', async () => {
    vi.stubGlobal('Audio', MockPlaylistAudio);

    mockFetch(() => json({
      ...detail,
      item_count: 4,
      items: [
        { ...songItem, id: 104, position: 3 },
        unavailableItem,
        songItem,
        {
          ...songItem,
          id: 103,
          position: 2,
          song: {
            ...songItem.song!,
            id: 12,
            title: 'Evening light',
          },
        },
      ],
    }));

    openAt('/playlists/42');

    fireEvent.click(await screen.findByRole('button', {
      name: 'Play playlist',
    }));

    await waitFor(() =>
      expect(screen.getByTestId('playback-status'))
        .toHaveTextContent('playing'),
    );

    expect(screen.getByTestId('queue-ids'))
      .toHaveTextContent('11,12,11');

    expect(screen.getByTestId('current-track'))
      .toHaveTextContent('11');

    expect(testStreamResolver).toHaveBeenCalledWith(
      11,
      expect.any(AbortSignal),
    );
  });

  it('disables playback when no songs are playable', async () => {
    mockFetch(() => json({
      ...detail,
      items: [unavailableItem],
      item_count: 1,
    }));

    openAt('/playlists/42');

    expect(await screen.findByRole('button', {
      name: 'Play playlist',
    })).toBeDisabled();

    expect(testStreamResolver).not.toHaveBeenCalled();
  });

  it('preserves playback when navigating away from a playlist', async () => {
    vi.stubGlobal('Audio', MockPlaylistAudio);

    mockFetch((url) =>
      url.includes('/playlists/42/')
        ? json(detail)
        : json(pageOf([playlist])),
    );

    openAt('/playlists/42');

    fireEvent.click(await screen.findByRole('button', {
      name: 'Play playlist',
    }));

    await waitFor(() =>
      expect(screen.getByTestId('playback-status'))
        .toHaveTextContent('playing'),
    );

    fireEvent.click(screen.getByRole('link', {
      name: 'Back to my library',
    }));

    await screen.findByRole('heading', {
      name: 'My library',
    });

    expect(screen.getByTestId('current-track'))
      .toHaveTextContent('11');

    expect(screen.getByTestId('playback-status'))
      .toHaveTextContent('playing');

    expect(testStreamResolver).toHaveBeenCalledTimes(1);
  });
});

describe('Copy link, hearts and library filters', () => {
  const publicDetail = { ...detail, is_public: true };

  it('copies the link of a public playlist', async () => {
    const writeText = vi.fn(async () => undefined);
    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } });
    mockFetch(() => json(publicDetail));
    openAt('/playlists/42', '99');

    fireEvent.click(await screen.findByRole('button', { name: 'Copy link' }));

    expect(await screen.findByRole('button', { name: 'Link copied' })).toBeInTheDocument();
    expect(writeText).toHaveBeenCalledWith(`${window.location.origin}/playlists/42`);
  });

  it('shows the link to copy by hand when the clipboard is unavailable', async () => {
    vi.stubGlobal('navigator', { ...navigator, clipboard: undefined });
    mockFetch(() => json(publicDetail));
    openAt('/playlists/42');

    fireEvent.click(await screen.findByRole('button', { name: 'Copy link' }));

    expect(await screen.findByRole('textbox', { name: 'Playlist link' }))
      .toHaveValue(`${window.location.origin}/playlists/42`);
  });

  it('offers no link for a private playlist', async () => {
    mockFetch(() => json(detail));
    openAt('/playlists/42');

    await screen.findByRole('heading', { name: 'Study music' });
    expect(screen.queryByRole('button', { name: 'Copy link' })).not.toBeInTheDocument();
  });

  it('likes a song from its playlist row', async () => {
    const mock = mockFetch((url) => (url.includes('/like/')
      ? json({ liked: true, like_count: 4 })
      : json(detail)));
    openAt('/playlists/42');

    fireEvent.click(await screen.findByRole('button', { name: 'Like Morning light' }));

    expect(await screen.findByRole('button', { name: 'Unlike Morning light' }))
      .toHaveAttribute('aria-pressed', 'true');
    expect(mock).toHaveBeenCalledWith(
      expect.stringContaining('/api/catalogue/songs/11/like/'),
      expect.objectContaining({ method: 'POST' }),
    );
    // Unavailable songs get no heart.
    expect(screen.getAllByRole('button', { name: /^(Un)?[Ll]ike / })).toHaveLength(1);
  });

  it('filters My library by Playlists, Albums and Saved', async () => {
    const savedAlbum: SavedAlbum = {
      id: 2, title: 'In Rainbows', artist: { id: 5, username: 'radiohead' }, description: '',
      cover: null, release_date: null, song_count: 10, created_at: '2026-11-28T17:00:00Z',
      saved_at: '2026-12-09T10:00:00Z',
    };
    const savedPlaylist: SavedPlaylist = {
      ...playlist, id: 50, name: 'Mert mix', owner: { id: 8, username: 'mert' }, is_public: true,
      saved_at: '2026-12-08T10:00:00Z',
    };
    mockFetch(() => json({}), () => json(overviewOf({
      playlists: [playlist], albums: [savedAlbum], saved: [savedPlaylist],
    })));
    openAt('/playlists');

    const titles = () => screen.getAllByRole('heading', { level: 3 }).map((h) => h.textContent);
    const chip = (name: string) => screen.getByRole('button', { name });

    await screen.findByRole('list', { name: 'Your library' });
    expect(chip('All')).toHaveAttribute('aria-pressed', 'true');
    expect(titles()).toEqual(['Liked songs', 'Study music', 'In Rainbows', 'Mert mix']);

    fireEvent.click(chip('Playlists'));
    expect(chip('Playlists')).toHaveAttribute('aria-pressed', 'true');
    expect(titles()).toEqual(['Liked songs', 'Study music', 'Mert mix']);

    fireEvent.click(chip('Albums'));
    expect(titles()).toEqual(['In Rainbows']);

    fireEvent.click(chip('Saved'));
    expect(titles()).toEqual(['In Rainbows', 'Mert mix']);
  });

  it('says when a filter has nothing to show', async () => {
    mockFetch(() => json({}));
    openAt('/playlists');

    await screen.findByRole('list', { name: 'Your library' });
    fireEvent.click(screen.getByRole('button', { name: 'Albums' }));

    expect(screen.queryByRole('list', { name: 'Your library' })).not.toBeInTheDocument();
    expect(screen.getByText(/No saved albums yet/)).toBeInTheDocument();
  });
});
