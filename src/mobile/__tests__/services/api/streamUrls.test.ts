import { createHttpClient } from '@/services/api/httpClient';
import { createStreamUrls } from '@/services/api/streamUrls';
import { createFakeFetch } from '../../helpers/fakeFetch';
import { createMemoryTokenStore } from '../../helpers/memoryTokenStore';

const NOW = Date.parse('2026-12-16T12:00:00Z');
const inSeconds = (s: number) => new Date(NOW + s * 1000).toISOString();
const access = (url: string, seconds = 3600) => ({ stream_url: url, expires_at: inSeconds(seconds) });

function setup() {
  const server = createFakeFetch();
  const http = createHttpClient({
    baseUrl: 'https://api.test',
    tokens: createMemoryTokenStore({ access: 'a', refresh: 'r' }),
    fetch: server.fetch,
  });
  let now = NOW;
  const urls = createStreamUrls(http, () => now);
  return { server, urls, advance: (s: number) => (now += s * 1000) };
}

describe('streamUrls', () => {
  it('asks for the URL of a song and keeps it', async () => {
    const { server, urls } = setup();
    server.json(200, access('https://cdn/1'));

    await expect(urls.get('1')).resolves.toBe('https://cdn/1');
    await expect(urls.get('1')).resolves.toBe('https://cdn/1');

    expect(server.calls.map((c) => c.url)).toEqual([
      'https://api.test/api/catalogue/songs/1/stream/',
    ]);
    expect(urls.isFresh('1')).toBe(true);
  });

  it('asks again shortly before the URL expires', async () => {
    const { server, urls, advance } = setup();
    server.json(200, access('https://cdn/old', 100)).json(200, access('https://cdn/new'));
    await urls.get('1');
    advance(50);
    expect(urls.isFresh('1')).toBe(false);
    await expect(urls.get('1')).resolves.toBe('https://cdn/new');
  });

  it('asks again when a fresh URL is wanted', async () => {
    const { server, urls } = setup();
    server.json(200, access('https://cdn/old')).json(200, access('https://cdn/new'));
    await urls.get('1');
    await expect(urls.get('1', { fresh: true })).resolves.toBe('https://cdn/new');
  });

  it('rejects an id the server cannot have', async () => {
    const { server, urls } = setup();
    await expect(urls.get('s1')).rejects.toMatchObject({ status: 404 });
    expect(server.calls).toHaveLength(0);
  });

  it('loads the URLs of coming songs in one request', async () => {
    const { server, urls } = setup();
    server.json(200, access('https://cdn/1')).json(200, {
      results: [{ song: { id: 2 }, ...access('https://cdn/2') }],
      unavailable: [3],
    });
    await urls.get('1');

    await urls.prefetch(['1', '2', '3', 's4']);

    expect(server.calls[1]).toMatchObject({
      url: 'https://api.test/api/stream-urls/',
      method: 'POST',
      body: { song_ids: [2, 3] },
    });
    await expect(urls.get('2')).resolves.toBe('https://cdn/2');
    expect(server.calls).toHaveLength(2);
  });

  it('asks nothing when every URL is known, and ignores a failed prefetch', async () => {
    const { server, urls } = setup();
    await urls.prefetch([]);
    expect(server.calls).toHaveLength(0);
    server.offline();
    await expect(urls.prefetch(['1'])).resolves.toBeUndefined();
  });
});
