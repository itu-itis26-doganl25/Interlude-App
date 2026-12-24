// The sidebar's library list (team feedback: My library in the sidebar, like Spotify).

import { act, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.unmock('../../src/components/SidebarLibrary');

import { SessionProvider } from '../../src/auth/SessionContext';
import { SidebarLibrary } from '../../src/components/SidebarLibrary';
import { notifyLibraryChanged } from '../../src/features/library/libraryEvents';

const fetchMock = vi.fn<typeof fetch>();

function json(data: unknown, status = 200) {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json' } });
}

const owner = { id: 7, username: 'sevval' };
const other = { id: 9, username: 'lara' };

function overview(extra: { playlists?: unknown[] } = {}) {
  const playlists = extra.playlists ?? [
    { id: 1, name: 'Study focus', description: '', cover_url: null, is_public: false, is_displayed: false,
      owner, item_count: 3, created_at: '2026-12-01T10:00:00Z', updated_at: '2026-12-10T10:00:00Z' },
  ];
  return {
    liked_songs: { count: 12, results: [] },
    playlists: { count: playlists.length, results: playlists },
    saved_albums: { count: 1, results: [
      { id: 4, title: 'Souvlaki', artist: { id: 3, username: 'slowdive' }, description: '', cover: null,
        release_date: null, song_count: 10, created_at: '2026-11-01T10:00:00Z', saved_at: '2026-12-15T10:00:00Z' },
    ] },
    saved_playlists: { count: 1, results: [
      { id: 8, name: 'Lara mix', description: '', cover_url: null, is_public: true, is_displayed: true,
        owner: other, item_count: 5, created_at: '2026-11-01T10:00:00Z', updated_at: '2026-11-01T10:00:00Z',
        saved_at: '2026-12-05T10:00:00Z' },
    ] },
    saved_artist_playlists: { count: 1, results: [
      { id: 3, artist: { id: 3, username: 'slowdive', display_name: 'Slowdive', avatar_url: null, role: 'musician' },
        song_count: 9, saved_at: '2026-12-12T10:00:00Z' },
    ] },
  };
}

function renderSidebar() {
  return render(
    <SessionProvider initialValue={{ status: 'authenticated', role: 'listener', userId: '7', username: 'sevval' }}>
      <MemoryRouter initialEntries={['/']}>
        <SidebarLibrary />
      </MemoryRouter>
    </SessionProvider>,
  );
}

beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('Sidebar library', () => {
  it('lists liked songs, then the library newest first, with what each item is', async () => {
    fetchMock.mockResolvedValue(json(overview()));
    renderSidebar();

    const library = await screen.findByRole('region', { name: 'Your library' });
    await within(library).findByText('Souvlaki');
    const names = within(library).getAllByRole('link')
      .map((link) => link.querySelector('.nav-library-name')?.textContent).filter(Boolean);
    expect(names).toEqual(['Liked songs', 'Souvlaki', 'All about Slowdive', 'Study focus', 'Lara mix']);
    expect(within(library).getByRole('link', { name: /All about Slowdive/ }))
      .toHaveAttribute('href', '/musicians/3/songs');
    expect(within(library).getByText('Playlist · Interlude')).toBeInTheDocument();
    expect(within(library).getByText('Playlist · 12 songs')).toBeInTheDocument();
    expect(within(library).getByText('Album · slowdive')).toBeInTheDocument();
    expect(within(library).getByText('Playlist · lara')).toBeInTheDocument();
    expect(within(library).getByRole('link', { name: /Souvlaki/ })).toHaveAttribute('href', '/albums/4');
    expect(within(library).getByRole('link', { name: 'Show all' })).toHaveAttribute('href', '/playlists');
  });

  it('reloads when the library changes', async () => {
    fetchMock.mockResolvedValueOnce(json(overview()));
    renderSidebar();
    await screen.findByText('Study focus');

    fetchMock.mockResolvedValueOnce(json(overview({ playlists: [] })));
    act(() => { notifyLibraryChanged(undefined); });

    await waitFor(() => expect(screen.queryByText('Study focus')).not.toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('keeps just Liked songs when the library cannot load', async () => {
    fetchMock.mockResolvedValue(json({ error: { code: 'server_error', message: 'Down' } }, 500));
    renderSidebar();

    expect(await screen.findByText('Liked songs')).toBeInTheDocument();
    await waitFor(() => expect(fetchMock).toHaveBeenCalled());
    expect(screen.queryByText('Study focus')).not.toBeInTheDocument();
  });
});
