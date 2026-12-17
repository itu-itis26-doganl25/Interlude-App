import { createHttpClient } from '@/services/api/httpClient';
import { createApiMusicService } from '@/services/api/musicApi';
import { createFakeFetch } from '../../helpers/fakeFetch';
import { createMemoryTokenStore } from '../../helpers/memoryTokenStore';

const artist = { id: 3, username: 'nova_01' };
const song = (id: number) => ({
  id,
  title: `Song ${id}`,
  artist,
  album: 5,
  cover: null,
  duration_seconds: 60,
});
const album = {
  id: 5,
  title: 'Static Dreams',
  artist,
  cover: 'https://cdn.test/album.jpg',
  release_date: null,
  song_count: 2,
};
const room = (id: number, participant_count: number) => ({
  id,
  name: `Room ${id}`,
  host: artist,
  participant_count,
  current_song: null,
});

function setup() {
  const server = createFakeFetch();
  const http = createHttpClient({
    baseUrl: 'https://api.test',
    tokens: createMemoryTokenStore({ access: 'a', refresh: 'r' }),
    fetch: server.fetch,
  });
  const names = {
    resolve: jest.fn(async () => new Map([[3, 'Nova Wave']])),
  };
  return { server, names, music: createApiMusicService(http, names) };
}

describe('apiMusicService', () => {
  it('builds the home feed, busiest rooms first', async () => {
    const { server, music } = setup();
    server.json(200, {
      rooms: [room(1, 2), room(2, 8)],
      trending: [song(11)],
      new_songs: [],
      new_albums: [album],
    });

    const feed = await music.getBrowseFeed();

    expect(server.calls[0].url).toBe('https://api.test/api/analytics/browse/');
    expect(feed.liveRooms.map((r) => r.id)).toEqual(['2', '1']);
    expect(feed.trendingSongs[0]).toMatchObject({ id: '11', artistName: 'Nova Wave' });
    expect(feed.newReleases[0]).toMatchObject({ id: '5', trackCount: 2 });
  });

  it('searches every section', async () => {
    const { server, music } = setup();
    server.json(200, {
      songs: { results: [song(11)] },
      albums: { results: [album] },
      artists: {
        results: [{ id: 3, username: 'nova_01', display_name: 'Nova Wave', avatar_url: null }],
      },
      rooms: { results: [room(1, 2)] },
    });

    const results = await music.search(' nova ');

    expect(server.calls[0].url).toBe('https://api.test/api/search/?q=nova&limit=20');
    expect(results.songs).toHaveLength(1);
    expect(results.albums).toHaveLength(1);
    expect(results.artists[0].displayName).toBe('Nova Wave');
    expect(results.rooms[0].hostName).toBe('Nova Wave');
  });

  it('gets songs in the asked order and leaves out the missing ones', async () => {
    const { server, music } = setup();
    server.json(200, song(12)).error(404, 'not_found').json(200, song(11));

    const songs = await music.getSongs(['12', '99', 's1', '11']);

    expect(songs.map((s) => s.id)).toEqual(['12', '11']);
    expect(server.calls.map((c) => c.url)).toEqual([
      'https://api.test/api/catalogue/songs/12/',
      'https://api.test/api/catalogue/songs/99/',
      'https://api.test/api/catalogue/songs/11/',
    ]);
  });

  it('fails when the songs cannot be loaded', async () => {
    const { server, music } = setup();
    server.offline();
    await expect(music.getSongs(['12'])).rejects.toMatchObject({ code: 'network' });
  });

  it('gets an album; songs without a cover take the album cover', async () => {
    const { server, music } = setup();
    server.json(200, { ...album, songs: [song(11), song(12)] });

    const detail = await music.getAlbum('5');

    expect(server.calls[0].url).toBe('https://api.test/api/catalogue/albums/5/');
    expect(detail.album.songIds).toEqual(['11', '12']);
    expect(detail.songs[0].coverUrl).toBe('https://cdn.test/album.jpg');
  });

  it('rejects an album id the server cannot have', async () => {
    const { server, music } = setup();
    await expect(music.getAlbum('al1')).rejects.toMatchObject({ status: 404 });
    expect(server.calls).toHaveLength(0);
  });
});
