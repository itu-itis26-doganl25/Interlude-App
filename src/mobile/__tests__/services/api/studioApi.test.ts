import { createHttpClient } from '@/services/api/httpClient';
import { createApiStudioService } from '@/services/api/studioApi';
import { createFakeFetch } from '../../helpers/fakeFetch';
import { createMemoryTokenStore } from '../../helpers/memoryTokenStore';

const base = 'https://api.test/api/';
const metric = (value: number | null, previous: number | null = 0) => ({ value, previous });
const figures = (patch: object = {}) => ({
  range: { start: '2026-12-10', end: '2026-12-16' },
  plays: metric(9, 3),
  unique_listeners: metric(4),
  likes: metric(2),
  room_plays: metric(1),
  completion_rate: metric(null, null),
  ...patch,
});
const dashboard = {
  tracks: [
    { song_id: 1, plays: 2 },
    { song_id: 2, plays: 7 },
    { song_id: 3, plays: 0 },
  ],
  plays_over_time: Array.from({ length: 30 }, (_, i) => ({ period: `d${i}`, plays: 1 })),
};
const artist = { id: 5, username: 'nova' };
const song = (id: number, album: number | null) => ({
  id,
  title: `S${id}`,
  artist,
  album,
  cover: null,
  duration_seconds: 100,
});
const album = { id: 8, title: 'A', artist, cover: null, release_date: null, song_count: 2 };
const pageOf = (...results: object[]) => ({ status: 200, body: { next: null, results } });

/** Answers by address, as the requests run side by side. */
function setup(studio: object = figures()) {
  const server = createFakeFetch();
  const answers = (call: { url: string }) => {
    const path = call.url.replace(base, '').split('?')[0];
    if (path === 'analytics/studio/') return { status: 200, body: studio };
    if (path === 'analytics/dashboard/') return { status: 200, body: dashboard };
    if (path === 'catalogue/songs/mine/') return pageOf(song(1, 8), song(2, 8), song(3, null));
    if (path === 'catalogue/albums/mine/') return pageOf(album);
    if (path === 'catalogue/genres/') return { status: 200, body: [{ id: 1, name: 'Jazz' }] };
    return { status: 201, body: {} };
  };
  for (let i = 0; i < 6; i++) server.answer(answers);
  const http = createHttpClient({
    baseUrl: 'https://api.test',
    tokens: createMemoryTokenStore({ access: 'a', refresh: 'r' }),
    fetch: server.fetch,
  });
  const studioService = createApiStudioService({
    http,
    names: { resolve: async () => new Map([[5, 'Nova Wave']]) },
    readFile: (uri) => new Blob([uri]),
  });
  return { server, studioService };
}

describe('apiStudioService', () => {
  it('puts the figures, songs and albums together', async () => {
    const { server, studioService } = setup();
    const result = await studioService.getAnalytics('7d');

    expect(result.totalPlays).toEqual({ value: 9, previous: 3 });
    expect(result.completionRate).toBeUndefined();
    expect(result.newFollowers).toBeUndefined();
    expect(result.topSongs.map((s) => [s.song.title, s.plays])).toEqual([
      ['S2', 7],
      ['S1', 2],
    ]);
    expect(result.albumPerformance).toMatchObject([{ album: { title: 'A' }, plays: 9 }]);
    expect(server.calls.map((c) => c.url)).toContain(
      `${base}analytics/dashboard/?start=2026-12-10&end=2026-12-16`,
    );
  });

  it('passes on the optional figures when the server has them', async () => {
    const { studioService } = setup(
      figures({ completion_rate: metric(50, null), new_followers: metric(3, 1) }),
    );
    const result = await studioService.getAnalytics('7d');
    expect(result.completionRate).toEqual({ value: 50, previous: 0 });
    expect(result.newFollowers).toEqual({ value: 3, previous: 1 });
  });

  it('sums up the last 30 days for the profile card', async () => {
    const { studioService } = setup();
    await expect(studioService.getSummary()).resolves.toEqual({
      totalPlays: 30,
      last7Days: [1, 1, 1, 1, 1, 1, 1],
    });
  });

  it('gives the albums and genres a song can have', async () => {
    const { studioService } = setup();
    await expect(studioService.getUploadOptions()).resolves.toEqual({
      albums: [{ id: '8', title: 'A' }],
      genres: ['Jazz'],
    });
  });

  it('uploads a song as a form', async () => {
    const { server, studioService } = setup();
    const append = jest.spyOn(FormData.prototype, 'append');
    server.calls.length = 0;
    await studioService.uploadSong({
      title: ' Night ',
      albumId: null,
      trackNumber: 3,
      genres: ['Jazz', 'Pop'],
      rightsConfirmed: true,
      publish: false,
      audio: { uri: 'file:///a.mp3', name: 'a.mp3', size: 1 },
      cover: null,
    });

    expect(append.mock.calls.map(([name, value]) => [name, typeof value === 'string' && value]))
      .toEqual([
        ['title', 'Night'],
        ['album', ''],
        ['track_number', ''],
        ['genres', 'Jazz'],
        ['genres', 'Pop'],
        ['rights_confirmed', 'true'],
        ['is_published', 'false'],
        ['audio_file', false],
      ]);
    append.mockRestore();
  });
});
