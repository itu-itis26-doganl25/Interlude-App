import { beforeEach, describe, expect, it, vi } from 'vitest';
import { searchRequestSongs } from '../../src/features/rooms/songRequestSearch';

const { songs } = vi.hoisted(() => ({
  songs: vi.fn(),
}));

vi.mock('../../src/features/catalogue/api', () => ({
  catalogueApi: { songs },
}));

beforeEach(() => {
  songs.mockReset();
});

describe('Song request catalogue search', () => {
  it('does not call the API for blank queries', async () => {
    expect(await searchRequestSongs('   ')).toEqual([]);
    expect(songs).not.toHaveBeenCalled();
  });

  it('searches the catalogue and excludes unpublished songs', async () => {
    songs.mockResolvedValue({
      results: [
        { id: 1, title: 'Published Song', is_published: true },
        { id: 2, title: 'Draft Song', is_published: false },
      ],
    });

    expect(await searchRequestSongs('  Song  ')).toEqual([
      { id: 1, title: 'Published Song' },
    ]);

    expect(songs).toHaveBeenCalledWith({
      search: 'Song',
      page: 1,
      pageSize: 20,
      ordering: 'title',
    });
  });

  it('returns an empty list when no songs match', async () => {
    songs.mockResolvedValue({ results: [] });

    expect(await searchRequestSongs('Missing')).toEqual([]);
  });

  it('propagates catalogue API errors', async () => {
    songs.mockRejectedValue(new Error('Catalogue unavailable'));

    await expect(searchRequestSongs('Song'))
      .rejects.toThrow('Catalogue unavailable');
  });
});
