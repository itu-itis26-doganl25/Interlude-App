import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { SongRequestLibrary } from '../../src/features/rooms/SongRequestLibrary';
import { libraryApi } from '../../src/features/library/api';
import { catalogueApi } from '../../src/features/catalogue/api';
import type { Page, Song } from '../../src/features/catalogue/api';
import type { SavedAlbum } from '../../src/features/library/api';

vi.mock('../../src/features/library/api', () => ({
  libraryApi: { likedSongs: vi.fn(), savedAlbums: vi.fn(), savedPlaylists: vi.fn() },
}));
vi.mock('../../src/features/catalogue/api', () => ({ catalogueApi: { album: vi.fn() } }));

beforeEach(() => {
  vi.resetAllMocks();
  vi.mocked(libraryApi.likedSongs).mockResolvedValue({ count: 0, previous: null, next: null, results: [] });
});
afterEach(cleanup);

const album = { id: 5, title: 'Saved album', song_count: 2 } as SavedAlbum;
const song = { id: 9, title: 'Playable song', is_published: true } as Song;
const draft = { ...song, id: 10, title: 'Draft song', is_published: false };
const albumPage = { count: 1, next: null, previous: null, results: [album] } as Page<SavedAlbum>;

describe('Saved albums in the room song library', () => {
  it.each([false, true])('opens an album and only selects published songs (queue=%s)', async (addsToQueue) => {
    vi.mocked(libraryApi.savedAlbums).mockResolvedValue(albumPage);
    vi.mocked(catalogueApi.album).mockResolvedValue({ ...album, songs: [song, draft] });
    const onRequest = vi.fn();
    render(<SongRequestLibrary disabled={false} onRequest={onRequest} addsToQueue={addsToQueue} />);
    fireEvent.click(screen.getByRole('button', { name: 'Saved albums' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Open Saved album' }));
    const button = await screen.findByRole('button', {
      name: addsToQueue ? 'Add Playable song to queue' : 'Request Playable song',
    });
    expect(screen.queryByText('Draft song')).not.toBeInTheDocument();
    fireEvent.click(button);
    expect(onRequest).toHaveBeenCalledWith({ id: 9, title: 'Playable song' });
    expect(catalogueApi.album).toHaveBeenCalledWith(5);
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    await screen.findByRole('button', { name: 'Open Saved album' });
  });

  it('paginates saved albums and retries failures', async () => {
    vi.mocked(libraryApi.savedAlbums)
      .mockRejectedValueOnce(new Error('offline'))
      .mockResolvedValueOnce({ ...albumPage, next: 'next' })
      .mockResolvedValueOnce({ ...albumPage, previous: 'previous' });
    render(<SongRequestLibrary disabled={false} onRequest={vi.fn()} />);
    fireEvent.click(screen.getByRole('button', { name: 'Saved albums' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Next' }));
    await waitFor(() => expect(libraryApi.savedAlbums).toHaveBeenLastCalledWith(2));
    expect(await screen.findByText('Page 2')).toBeInTheDocument();
  });
});
