import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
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
import type {
  Playlist,
  PlaylistDetail,
  PlaylistItem,
} from '../../src/features/playlists/api';

const playlist: Playlist = {
  id: 42,
  name: 'Study music',
  owner: { id: 7, username: 'listener' },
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

function mockFetch(
  handler: (url: string, init?: RequestInit) => Response,
) {
  const mock = vi.fn(async (url: string, init?: RequestInit) =>
    handler(url, init),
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
  it('lists the user playlists', async () => {
    mockFetch(() => json(pageOf([playlist])));

    openAt('/playlists');

    expect(
      await screen.findByRole('heading', {
        name: 'Study music',
      }),
    ).toBeInTheDocument();

    expect(
      screen.getByText('Hidden from profile'),
    ).toBeInTheDocument();
  });

  it('handles an empty playlist collection', async () => {
    mockFetch(() => json(pageOf([])));

    openAt('/playlists');

    expect(
      await screen.findByText('No playlists yet'),
    ).toBeInTheDocument();
  });

  it('loads the next page of playlists', async () => {
    const mock = mockFetch((url) => {
      if (url.includes('page=2')) {
        return json(pageOf([
          { ...playlist, id: 43, name: 'Evening music' },
        ], null, '/api/playlists/?page=1'));
      }

      return json(pageOf(
        [playlist],
        '/api/playlists/?page=2',
      ));
    });

    openAt('/playlists');

    await screen.findByText('Study music');
    fireEvent.click(screen.getByRole('button', { name: 'Next' }));

    expect(
      await screen.findByText('Evening music'),
    ).toBeInTheDocument();

    expect(mock.mock.calls.some(
      ([url]) => url.includes('page=2'),
    )).toBe(true);
  });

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

    fireEvent.change(
      screen.getByRole('textbox', { name: 'Playlist name' }),
      { target: { value: 'New playlist' } },
    );

    fireEvent.click(
      screen.getByRole('button', { name: 'Create playlist' }),
    );

    expect(
      await screen.findByRole('heading', { name: 'New playlist' }),
    ).toBeInTheDocument();

    const request = mock.mock.calls.find(
      ([, init]) => init?.method === 'POST',
    );

    expect(JSON.parse(String(request?.[1]?.body))).toEqual({
      name: 'New playlist',
      is_displayed: false,
    });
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

  it('renames an owned playlist', async () => {
    const mock = mockFetch((_url, init) => {
      if (init?.method === 'PATCH') {
        return json({ ...playlist, name: 'Focus music' });
      }

      return json(detail);
    });

    openAt('/playlists/42');

    const input = await screen.findByRole('textbox', {
      name: 'Playlist name',
    });

    fireEvent.change(input, {
      target: { value: 'Focus music' },
    });

    fireEvent.click(
      screen.getByRole('button', { name: 'Rename' }),
    );

    expect(
      await screen.findByRole('heading', { name: 'Focus music' }),
    ).toBeInTheDocument();

    const request = mock.mock.calls.find(
      ([, init]) => init?.method === 'PATCH',
    );

    expect(JSON.parse(String(request?.[1]?.body))).toEqual({
      name: 'Focus music',
    });
  });

  it('updates playlist visibility', async () => {
    const mock = mockFetch((_url, init) => {
      if (init?.method === 'PATCH') {
        return json({ ...playlist, is_displayed: true });
      }

      return json(detail);
    });

    openAt('/playlists/42');

    const checkbox = await screen.findByRole('checkbox', {
      name: 'Show on my profile',
    });

    expect(checkbox).not.toBeChecked();

    fireEvent.click(checkbox);

    await waitFor(() => expect(checkbox).toBeChecked());

    const request = mock.mock.calls.find(
      ([, init]) => init?.method === 'PATCH',
    );

    expect(JSON.parse(String(request?.[1]?.body))).toEqual({
      is_displayed: true,
    });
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

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Delete playlist',
      }),
    );

    fireEvent.click(
      screen.getByRole('button', {
        name: 'Confirm deletion',
      }),
    );

    expect(
      await screen.findByRole('heading', { name: 'My playlists' }),
    ).toBeInTheDocument();

    expect(mock.mock.calls.some(
      ([url, init]) =>
        url.endsWith('/playlists/42/') &&
        init?.method === 'DELETE',
    )).toBe(true);
  });

  it('hides management controls from other users', async () => {
    mockFetch(() => json({
      ...detail,
      is_displayed: true,
    }));

    openAt('/playlists/42', '99');

    await screen.findByRole('heading', { name: 'Study music' });

    expect(
      screen.queryByRole('button', { name: 'Rename' }),
    ).not.toBeInTheDocument();

    expect(
      screen.queryByRole('checkbox', {
        name: 'Show on my profile',
      }),
    ).not.toBeInTheDocument();

    expect(
      screen.queryByRole('button', {
        name: 'Delete playlist',
      }),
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

    const select = await screen.findByRole('combobox', {
      name: 'Choose a playlist',
    });

    fireEvent.change(select, { target: { value: '42' } });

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

  it('loads displayed playlists for a public profile', async () => {
    const mock = mockFetch(() => json(pageOf([
      { ...playlist, is_displayed: true },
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

  it('handles an API error and allows retry', async () => {
    let attempts = 0;

    mockFetch(() => {
      attempts += 1;

      return attempts === 1
        ? json({ detail: 'Server error' }, 500)
        : json(pageOf([playlist]));
    });

    openAt('/playlists');

    expect(await screen.findByRole('alert'))
      .toBeInTheDocument();

    fireEvent.click(
      screen.getByRole('button', { name: 'Try again' }),
    );

    expect(
      await screen.findByText('Study music'),
    ).toBeInTheDocument();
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
      name: 'Back to playlists',
    }));

    await screen.findByRole('heading', {
      name: 'My playlists',
    });

    expect(screen.getByTestId('current-track'))
      .toHaveTextContent('11');

    expect(screen.getByTestId('playback-status'))
      .toHaveTextContent('playing');

    expect(testStreamResolver).toHaveBeenCalledTimes(1);
  });
});
