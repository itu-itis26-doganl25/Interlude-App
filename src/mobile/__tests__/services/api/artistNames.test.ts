import { createArtistNames } from '@/services/api/artistNames';
import { createHttpClient } from '@/services/api/httpClient';
import { createFakeFetch } from '../../helpers/fakeFetch';
import { createMemoryTokenStore } from '../../helpers/memoryTokenStore';

const nova = { id: 3, username: 'nova_01' };
const lumen = { id: 4, username: 'lumen_9' };
const profile = (display_name: string) => ({ user: { display_name } });

function setup() {
  const server = createFakeFetch();
  const http = createHttpClient({
    baseUrl: 'https://api.test',
    tokens: createMemoryTokenStore({ access: 'a', refresh: 'r' }),
    fetch: server.fetch,
  });
  return { server, names: createArtistNames(http) };
}

describe('artistNames', () => {
  it('reads each person once from the profile', async () => {
    const { server, names } = setup();
    server.json(200, profile('Nova Wave')).json(200, profile('Lumen'));

    const result = await names.resolve([nova, lumen, nova]);

    expect(result).toEqual(
      new Map([
        [3, 'Nova Wave'],
        [4, 'Lumen'],
      ]),
    );
    expect(server.calls.map((c) => c.url)).toEqual([
      'https://api.test/api/profiles/3/',
      'https://api.test/api/profiles/4/',
    ]);
  });

  it('remembers names', async () => {
    const { server, names } = setup();
    server.json(200, profile('Nova Wave'));
    await names.resolve([nova]);
    await expect(names.resolve([nova])).resolves.toEqual(new Map([[3, 'Nova Wave']]));
    expect(server.calls).toHaveLength(1);
  });

  it('shares a request that is still running', async () => {
    const { server, names } = setup();
    server.json(200, profile('Nova Wave'));
    await Promise.all([names.resolve([nova]), names.resolve([nova])]);
    expect(server.calls).toHaveLength(1);
  });

  it('shows the username when the profile fails, and tries again later', async () => {
    const { server, names } = setup();
    server.offline().json(200, profile('Nova Wave'));

    await expect(names.resolve([nova])).resolves.toEqual(new Map([[3, 'nova_01']]));
    await expect(names.resolve([nova])).resolves.toEqual(new Map([[3, 'Nova Wave']]));
  });

  it('shows the username when there is no display name', async () => {
    const { server, names } = setup();
    server.json(200, profile(''));
    await expect(names.resolve([nova])).resolves.toEqual(new Map([[3, 'nova_01']]));
  });

  it('asks for at most six profiles at a time', async () => {
    let running = 0;
    let highest = 0;
    const names = createArtistNames({
      request: async <T,>() => {
        running += 1;
        highest = Math.max(highest, running);
        await new Promise((r) => setTimeout(r, 1));
        running -= 1;
        return profile('x') as T;
      },
      accessToken: async () => null,
      onSessionExpired: () => () => {},
    });

    await names.resolve(Array.from({ length: 20 }, (_, i) => ({ id: i + 1, username: 'u' })));

    expect(highest).toBe(6);
  });
});
