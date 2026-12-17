import {
  cleanup,
  fireEvent,
  render,
  waitFor,
} from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { catalogueApi } from '../../src/features/catalogue/api';
import { RoomSongArtwork } from '../../src/features/rooms/RoomSongArtwork';

vi.mock('../../src/features/catalogue/api', () => ({
  catalogueApi: {
    song: vi.fn(),
    album: vi.fn(),
  },
}));

const songMock = vi.mocked(catalogueApi.song);
const albumMock = vi.mocked(catalogueApi.album);

type Song = Awaited<ReturnType<typeof catalogueApi.song>>;
type Album = Awaited<ReturnType<typeof catalogueApi.album>>;

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
});

describe('RoomSongArtwork', () => {
  it('uses the song cover when available', async () => {
    songMock.mockResolvedValue({
      cover: '/song.jpg',
      album: 5,
    } as Song);

    const { container } = render(
      <RoomSongArtwork song={{ id: 1, title: 'Song' }} />
    );

    await waitFor(() => {
      expect(container.querySelector('img'))
        .toHaveAttribute('src', '/song.jpg');
    });

    expect(albumMock).not.toHaveBeenCalled();
  });

  it('falls back to the album cover', async () => {
    songMock.mockResolvedValue({
      cover: null,
      album: 5,
    } as Song);

    albumMock.mockResolvedValue({
      cover: '/album.jpg',
    } as Album);

    const { container } = render(
      <RoomSongArtwork song={{ id: 2, title: 'Song' }} />
    );

    await waitFor(() => {
      expect(container.querySelector('img'))
        .toHaveAttribute('src', '/album.jpg');
    });

    expect(albumMock).toHaveBeenCalledWith(5);
  });

  it('shows the fallback icon when no song is playing', () => {
    const { container } = render(
      <RoomSongArtwork song={null} />
    );

    expect(container.querySelector('svg')).toBeInTheDocument();
    expect(songMock).not.toHaveBeenCalled();
  });

  it('falls back to an icon when image loading fails', async () => {
    songMock.mockResolvedValue({
      cover: '/broken.jpg',
      album: null,
    } as Song);

    const { container } = render(
      <RoomSongArtwork song={{ id: 3, title: 'Song' }} />
    );

    await waitFor(() => {
      expect(container.querySelector('img')).toBeInTheDocument();
    });

    fireEvent.error(container.querySelector('img')!);

    expect(container.querySelector('img')).toBeNull();
    expect(container.querySelector('svg')).toBeInTheDocument();
  });

  it('shares concurrent artwork requests', async () => {
    songMock.mockResolvedValue({
      cover: '/shared.jpg',
      album: null,
    } as Song);

    const song = { id: 4, title: 'Shared song' };

    const { container } = render(
      <>
        <RoomSongArtwork song={song} />
        <RoomSongArtwork song={song} />
      </>
    );

    await waitFor(() => {
      expect(container.querySelectorAll('img')).toHaveLength(2);
    });

    expect(songMock).toHaveBeenCalledTimes(1);
  });
});
