import { createHttpClient } from '@/services/api/httpClient';
import { createFakeFetch } from '../../helpers/fakeFetch';
import { createMemoryTokenStore } from '../../helpers/memoryTokenStore';

function setup(tokens: { access: string; refresh: string } | null = { access: 'a1', refresh: 'r1' }) {
  const server = createFakeFetch();
  const store = createMemoryTokenStore(tokens);
  const http = createHttpClient({ baseUrl: 'https://api.test', tokens: store, fetch: server.fetch });
  return { server, http };
}

describe('accessToken', () => {
  it('gives the stored token without asking the server', async () => {
    const { server, http } = setup();
    await expect(http.accessToken()).resolves.toBe('a1');
    expect(server.calls).toHaveLength(0);
  });

  it('renews a refused token once, however many ask', async () => {
    const { server, http } = setup();
    server.json(200, { access: 'a2', refresh: 'r2' });
    await expect(Promise.all([http.accessToken('a1'), http.accessToken('a1')])).resolves.toEqual([
      'a2',
      'a2',
    ]);
    expect(server.calls).toHaveLength(1);
  });

  it('is null without a session', async () => {
    const { http } = setup(null);
    await expect(http.accessToken()).resolves.toBeNull();
  });
});
