import { createHttpClient } from '@/services/api/httpClient';
import { createApiLibraryService } from '@/services/api/libraryApi';
import { createFakeFetch } from '../../helpers/fakeFetch';
import { createMemoryTokenStore } from '../../helpers/memoryTokenStore';

const base = 'https://api.test/api/';
const artist = { id: 3, username: 'nova_01' };
const song = {
  id: 11,
  title: 'Song',
  artist,
  album: null,
  cover: null,
  duration_seconds: 60,
};
const playlist = (id: number) => ({
  id,
  name: `List ${id}`,
  owner: { id: 7, username: 'me' },
  cover_url: null,
  item_count: 2,
  created_at: '2026-12-01T00:00:00Z',
});
const section = (results: unknown[], count = results.length) => ({ count, results });
const overview = (patch: object = {}) => ({
  liked_songs: section([song]),
  saved_albums: section([]),
  followed_artists: section([
    { id: 3, username: 'nova_01', display_name: 'Nova Wave', avatar_url: null },
  ]),
  playlists: section([]),
  saved_playlists: section([]),
  ...patch,
});
const items = [
  { id: 100, song: { id: 11 } },
  { id: 101, song: null },
  { id: 102, song: { id: 11 } },
];

function setup() {
  const server = createFakeFetch();
  const http = createHttpClient({
    baseUrl: 'https://api.test',
    tokens: createMemoryTokenStore({ access: 'a', refresh: 'r' }),
    fetch: server.fetch,
  });
  const names = { resolve: jest.fn(async () => new Map([[3, 'Nova Wave']])) };
  const library = createApiLibraryService(http, names);
  const requests = () => server.calls.map((c) => `${c.method} ${c.url.replace(base, '')}`);
  return { server, library, requests };
}

describe('getLibrary', () => {
  it('maps every section and loads the songs of own playlists', async () => {
    const { server, library, requests } = setup();
    server
      .json(200, overview({ playlists: section([playlist(1)]), saved_playlists: section([playlist(2)]) }))
      .json(200, { ...playlist(1), items });

    const result = await library.getLibrary();

    expect(requests()).toEqual(['GET library/?limit=50', 'GET playlists/1/']);
    expect(result.likedSongs[0]).toMatchObject({ id: '11', artistName: 'Nova Wave' });
    expect(result.followedArtists[0].displayName).toBe('Nova Wave');
    expect(result.playlists[0]).toMatchObject({ id: '1', songIds: ['11'] });
    expect(result.savedPlaylists[0]).toMatchObject({
      id: '2',
      ownerName: 'me',
      songIds: [],
      songCount: 2,
    });
  });

  it('reads the pages of a section the overview cut short', async () => {
    const { server, library, requests } = setup();
    server
      .json(200, overview({ liked_songs: section([song], 2) }))
      .json(200, { next: 'x', results: [song] })
      .json(200, { next: null, results: [{ ...song, id: 12 }] });

    const result = await library.getLibrary();

    expect(result.likedSongs.map((s) => s.id)).toEqual(['11', '12']);
    expect(requests().slice(1)).toEqual([
      'GET library/songs/?page=1&page_size=100',
      'GET library/songs/?page=2&page_size=100',
    ]);
  });
});

describe('changes', () => {
  it.each([
    ['setLiked', true, 'POST catalogue/songs/5/like/'],
    ['setLiked', false, 'DELETE catalogue/songs/5/like/'],
    ['setAlbumSaved', true, 'POST library/albums/5/'],
    ['setPlaylistSaved', false, 'DELETE library/playlists/5/'],
  ] as const)('%s(%s)', async (method, on, request) => {
    const { server, library, requests } = setup();
    server.json(200, {});
    await library[method]('5', on);
    expect(requests()).toEqual([request]);
  });

  it('creates a playlist and adds a song to it, then removes that item', async () => {
    const { server, library, requests } = setup();
    server.json(201, playlist(4)).json(201, { id: 200 }).empty(204);

    const created = await library.createPlaylist('List 4');
    await library.addSongToPlaylist(created.id, '11');
    await library.removeSongFromPlaylist(created.id, '11');

    expect(server.calls[1].body).toEqual({ song: 11 });
    expect(requests()).toEqual([
      'POST playlists/',
      'POST playlists/4/items/',
      'DELETE playlists/4/items/200/',
    ]);
  });

  it('looks the items up when removing from a playlist it has not read', async () => {
    const { server, library, requests } = setup();
    server.json(200, { ...playlist(1), items }).empty(204).empty(204);

    await library.removeSongFromPlaylist('1', '11');

    expect(requests()).toEqual([
      'GET playlists/1/',
      'DELETE playlists/1/items/100/',
      'DELETE playlists/1/items/102/',
    ]);
  });
});

describe('getPlaylist', () => {
  it('returns a playlist with its playable songs', async () => {
    const { server, library } = setup();
    server.json(200, { ...playlist(1), items });
    await expect(library.getPlaylist('1')).resolves.toMatchObject({ songIds: ['11'], songCount: 1 });
  });

  it('rejects an id the server cannot have', async () => {
    const { server, library } = setup();
    await expect(library.getPlaylist('p1')).rejects.toMatchObject({ status: 404 });
    expect(server.calls).toHaveLength(0);
  });
});
