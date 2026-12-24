import {
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { AddAlbumToPlaylist, AddToPlaylist } from '../../src/features/playlists/AddToPlaylist';
import { playlistApi } from '../../src/features/playlists/api';

vi.mock('../../src/features/playlists/api', () => ({
  playlistApi: {
    list: vi.fn(),
    create: vi.fn(),
    addSong: vi.fn(),
    addAlbum: vi.fn(),
  },
  playlistErrorMessage: (err: unknown) =>
    err instanceof Error ? err.message : 'Request failed.',
}));

const listMock = vi.mocked(playlistApi.list);
const createMock = vi.mocked(playlistApi.create);
const addSongMock = vi.mocked(playlistApi.addSong);
const addAlbumMock = vi.mocked(playlistApi.addAlbum);

beforeEach(() => {
  listMock.mockResolvedValue({
    count: 0,
    next: null,
    previous: null,
    results: [],
  });

  createMock.mockResolvedValue({
    id: 7,
    name: 'Road Trip',
  } as Awaited<ReturnType<typeof playlistApi.create>>);

  addSongMock.mockResolvedValue(
    {} as Awaited<ReturnType<typeof playlistApi.addSong>>
  );
});

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

async function openCreation() {
  fireEvent.click(
    await screen.findByRole('button', { name: /Create new playlist/i })
  );

  fireEvent.change(screen.getByLabelText('New playlist name'), {
    target: { value: 'Road Trip' },
  });

  fireEvent.click(screen.getByRole('button', {
    name: 'Create and add',
  }));
}

describe('The pop-up', () => {
  const lists = Array.from({ length: 130 }, (_, i) => ({ id: i + 1, name: `List ${i + 1}` }));

  function mockPages() {
    listMock.mockImplementation(async (page = 1, size = 20) => ({
      count: lists.length,
      next: page * size < lists.length ? 'next' : null,
      previous: page > 1 ? 'previous' : null,
      results: lists.slice((page - 1) * size, page * size),
    }) as Awaited<ReturnType<typeof playlistApi.list>>);
  }

  it('lists every playlist without page buttons', async () => {
    mockPages();
    render(<AddToPlaylist songId={12} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add to playlist' }));

    expect(await screen.findAllByRole('radio')).toHaveLength(130);
    expect(screen.queryByRole('button', { name: /Previous|Next/ })).not.toBeInTheDocument();
  });

  it('is outside the row it was opened from and closes with Esc, × and a click outside', async () => {
    const { container } = render(<AddAlbumToPlaylist albumId={4} />);
    const closers = [
      () => fireEvent.keyDown(document, { key: 'Escape' }),
      () => fireEvent.click(screen.getByRole('button', { name: 'Close' })),
      () => fireEvent.mouseDown(screen.getByRole('dialog').parentElement!),
    ];
    for (const close of closers) {
      const button = screen.getByRole('button', { name: 'Add album to playlist' });
      fireEvent.click(button);
      const dialog = screen.getByRole('dialog', { name: 'Add album to playlist' });
      expect(container).not.toContainElement(dialog);
      await screen.findByText('Create a playlist first.');
      close();
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
      expect(button).toHaveFocus();
    }
  });

  it('says when the song is already there, and keeps the list', async () => {
    mockPages();
    addSongMock.mockRejectedValueOnce(new Error('This song is already in the playlist.'));
    render(<AddToPlaylist songId={12} />);
    fireEvent.click(screen.getByRole('button', { name: 'Add to playlist' }));
    fireEvent.click(await screen.findByRole('radio', { name: 'List 3' }));
    fireEvent.click(screen.getByRole('button', { name: 'Add song' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('This song is already in the playlist.');
    expect(addSongMock).toHaveBeenCalledWith(3, 12);
    expect(screen.getByRole('radio', { name: 'List 3' })).toBeChecked();
  });
});

describe('Inline playlist creation', () => {
  it('creates a playlist and adds the selected song', async () => {
    render(<AddToPlaylist songId={12} />);

    fireEvent.click(screen.getByRole('button', {
      name: 'Add to playlist',
    }));

    await openCreation();

    expect(await screen.findByText(
      'Playlist created. Song added to playlist.'
    )).toBeInTheDocument();

    expect(createMock).toHaveBeenCalledWith('Road Trip');
    expect(addSongMock).toHaveBeenCalledWith(7, 12);
  });

  it('is finished after creating: no second "Add song" for the same song', async () => {
    render(<AddToPlaylist songId={12} />);
    const opener = screen.getByRole('button', { name: 'Add to playlist' });
    fireEvent.click(opener);

    await openCreation();
    await screen.findByText('Playlist created. Song added to playlist.');

    // Adding again would only fail with "already in the playlist" (409).
    expect(screen.queryByRole('button', { name: 'Add song' })).not.toBeInTheDocument();
    expect(screen.queryByRole('radio')).not.toBeInTheDocument();

    const done = screen.getByRole('button', { name: 'Done' });
    expect(done).toHaveFocus();
    fireEvent.click(done);

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(opener).toHaveFocus();
    expect(addSongMock).toHaveBeenCalledTimes(1);
  });

  it('creates a playlist for an album', async () => {
    addAlbumMock.mockResolvedValue({
      added: [],
      skipped: 0,
    });

    render(<AddAlbumToPlaylist albumId={4} />);

    fireEvent.click(screen.getByRole('button', {
      name: 'Add album to playlist',
    }));

    await openCreation();

    await screen.findByText(/Playlist created/);

    expect(createMock).toHaveBeenCalledWith('Road Trip');
    expect(addAlbumMock).toHaveBeenCalledWith(7, 4);
  });

  it('does not add a song when creation fails', async () => {
    createMock.mockRejectedValueOnce(new Error('Creation failed.'));

    render(<AddToPlaylist songId={12} />);

    fireEvent.click(screen.getByRole('button', {
      name: 'Add to playlist',
    }));

    await openCreation();

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('Creation failed.');

    expect(addSongMock).not.toHaveBeenCalled();
  });

  it('allows retry without creating a duplicate playlist', async () => {
    addSongMock.mockRejectedValueOnce(new Error('Adding failed.'));

    render(<AddToPlaylist songId={12} />);

    fireEvent.click(screen.getByRole('button', {
      name: 'Add to playlist',
    }));

    await openCreation();

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('Playlist created, but adding failed.');

    expect(screen.getByRole('radio', { name: 'Road Trip' })).toBeChecked();

    fireEvent.click(screen.getByRole('button', {
      name: 'Add song',
    }));

    expect(await screen.findByText('Song added to playlist.'))
      .toBeInTheDocument();

    expect(createMock).toHaveBeenCalledTimes(1);
    expect(addSongMock).toHaveBeenCalledTimes(2);
  });
});
