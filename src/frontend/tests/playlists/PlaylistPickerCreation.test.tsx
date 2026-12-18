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

    expect(screen.getByLabelText('Choose a playlist'))
      .toHaveValue('7');

    fireEvent.click(screen.getByRole('button', {
      name: 'Add song',
    }));

    expect(await screen.findByText('Song added to playlist.'))
      .toBeInTheDocument();

    expect(createMock).toHaveBeenCalledTimes(1);
    expect(addSongMock).toHaveBeenCalledTimes(2);
  });
});
