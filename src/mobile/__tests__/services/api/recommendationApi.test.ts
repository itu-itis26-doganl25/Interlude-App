import { createHttpClient } from '@/services/api/httpClient';
import { createApiRecommendationService } from '@/services/api/recommendationApi';
import { createFakeFetch } from '../../helpers/fakeFetch';
import { createMemoryTokenStore } from '../../helpers/memoryTokenStore';

function setup() {
  const server = createFakeFetch();
  const http = createHttpClient({
    baseUrl: 'https://api.test',
    tokens: createMemoryTokenStore({ access: 'a', refresh: 'r' }),
    fetch: server.fetch,
  });
  const names = { resolve: jest.fn(async () => new Map<number, string>()) };
  return { server, service: createApiRecommendationService(http, names) };
}

describe('getUpNext', () => {
  it('asks for songs like the current one, without the queued ones', async () => {
    const { server, service } = setup();
    server.json(200, [
      {
        id: 12,
        title: 'Next',
        artist: { id: 3, username: 'nova_01' },
        album: null,
        cover: null,
        duration_seconds: 60,
      },
    ]);

    const songs = await service.getUpNext({
      seedSongId: '11',
      excludeSongIds: ['11', 's1', '14'],
      limit: 25,
    });

    expect(server.calls[0].url).toBe(
      'https://api.test/api/analytics/up-next/?seed=11&exclude=11%2C14&limit=10',
    );
    expect(songs[0]).toMatchObject({ id: '12', artistName: 'nova_01' });
  });

  it('asks nothing for a song the server cannot have', async () => {
    const { server, service } = setup();
    await expect(
      service.getUpNext({ seedSongId: 's1', excludeSongIds: [], limit: 10 }),
    ).resolves.toEqual([]);
    expect(server.calls).toHaveLength(0);
  });
});
