import { ApiError } from '@/services/api/errors';
import { createHttpClient } from '@/services/api/httpClient';
import { deferred } from '../../helpers/deferred';
import { createFakeFetch } from '../../helpers/fakeFetch';
import { createMemoryTokenStore } from '../../helpers/memoryTokenStore';

const BASE = 'https://api.test';
const OLD = { access: 'access-1', refresh: 'refresh-1' };
const NEW = { access: 'access-2', refresh: 'refresh-2' };

function setup(tokens = createMemoryTokenStore(OLD), options: { timeoutMs?: number } = {}) {
  const server = createFakeFetch();
  const client = createHttpClient({ baseUrl: BASE, tokens, fetch: server.fetch, ...options });
  const expired = jest.fn();
  client.onSessionExpired(expired);
  return { server, client, tokens, expired };
}

const failure = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => {
      throw new Error('Expected the request to fail');
    },
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(ApiError);
  return error as ApiError;
};

describe('httpClient – requests', () => {
  it('calls the /api/ path with the bearer token and returns the JSON', async () => {
    const { server, client } = setup();
    server.json(200, { id: 1 });

    await expect(client.request('auth/me/')).resolves.toEqual({ id: 1 });

    expect(server.calls[0].url).toBe('https://api.test/api/auth/me/');
    expect(server.calls[0].method).toBe('GET');
    expect(server.calls[0].headers.Authorization).toBe('Bearer access-1');
  });

  it('accepts a base URL with a trailing slash', async () => {
    const server = createFakeFetch().json(200, {});
    const client = createHttpClient({
      baseUrl: `${BASE}/`,
      tokens: createMemoryTokenStore(),
      fetch: server.fetch,
    });
    await client.request('health/', { auth: false });
    expect(server.calls[0].url).toBe('https://api.test/api/health/');
  });

  it('encodes the query and leaves out undefined values', async () => {
    const { server, client } = setup();
    server.json(200, {});
    await client.request('search/', { query: { q: 'a b&c', page: 2, type: undefined } });
    expect(server.calls[0].url).toBe('https://api.test/api/search/?q=a%20b%26c&page=2');
  });

  it('sends an object body as JSON', async () => {
    const { server, client } = setup();
    server.json(201, {});
    await client.request('playlists/', { method: 'POST', body: { name: 'Focus' } });
    expect(server.calls[0].body).toEqual({ name: 'Focus' });
    expect(server.calls[0].headers['Content-Type']).toBe('application/json');
  });

  it('sends FormData as it is, without setting the content type', async () => {
    const { server, client } = setup();
    server.json(200, {});
    const form = new FormData();
    await client.request('profiles/me/', { method: 'PATCH', body: form });
    expect(server.calls[0].body).toBe(form);
    expect(server.calls[0].headers['Content-Type']).toBeUndefined();
  });

  it('sends no token when auth is false', async () => {
    const { server, client } = setup();
    server.json(200, {});
    await client.request('auth/token/', { method: 'POST', body: {}, auth: false });
    expect(server.calls[0].headers.Authorization).toBeUndefined();
  });

  it('resolves undefined for an empty answer', async () => {
    const { server, client } = setup();
    server.empty(204);
    await expect(client.request('rooms/1/leave/', { method: 'POST' })).resolves.toBeUndefined();
  });
});

describe('httpClient – errors', () => {
  it('reads the error envelope, fields included', async () => {
    const { server, client } = setup();
    server.error(400, 'validation_error', 'email: Taken.', { email: ['Taken.'] });

    const error = await failure(client.request('auth/register/', { auth: false }));

    expect(error).toMatchObject({
      status: 400,
      code: 'validation_error',
      message: 'email: Taken.',
      fields: { email: ['Taken.'] },
    });
  });

  it('falls back to a DRF "detail" body', async () => {
    const { server, client } = setup();
    server.json(403, { detail: 'Join the room first.' });
    const error = await failure(client.request('rooms/1/media-token/'));
    expect(error).toMatchObject({ status: 403, message: 'Join the room first.' });
  });

  it('keeps the status when the body is not JSON', async () => {
    const { server, client } = setup();
    server.text(404, '<html>Container App is stopped</html>');
    const error = await failure(client.request('health/'));
    expect(error).toMatchObject({ status: 404, code: 'http_error' });
    expect(error.message).not.toContain('<html>');
  });

  it('rejects a successful answer that is not JSON', async () => {
    const { server, client } = setup();
    server.text(200, '<html></html>');
    await expect(failure(client.request('health/'))).resolves.toMatchObject({
      code: 'invalid_response',
    });
  });

  it('reports a network failure without a status and keeps the session', async () => {
    const { server, client, tokens, expired } = setup();
    server.offline();

    const error = await failure(client.request('auth/me/'));

    expect(error).toMatchObject({ status: null, code: 'network' });
    expect(tokens.current()).toEqual(OLD);
    expect(expired).not.toHaveBeenCalled();
  });

  it('gives up after the timeout', async () => {
    const { server, client } = setup(createMemoryTokenStore(OLD), { timeoutMs: 10 });
    server.hang();
    await expect(failure(client.request('auth/me/'))).resolves.toMatchObject({
      status: null,
      code: 'timeout',
    });
  });

  it('fails with a clear error when no base URL is configured', async () => {
    const server = createFakeFetch();
    const client = createHttpClient({
      baseUrl: undefined,
      tokens: createMemoryTokenStore(),
      fetch: server.fetch,
    });
    await expect(failure(client.request('health/'))).resolves.toMatchObject({ code: 'config' });
    expect(server.calls).toHaveLength(0);
  });
});

describe('httpClient – token refresh', () => {
  it('refreshes once after a 401, stores the rotated tokens and retries', async () => {
    const { server, client, tokens } = setup();
    server.error(401, 'token_not_valid').json(200, NEW).json(200, { ok: true });

    await expect(client.request('auth/me/')).resolves.toEqual({ ok: true });

    expect(server.calls[1]).toMatchObject({
      url: 'https://api.test/api/auth/token/refresh/',
      method: 'POST',
      body: { refresh: 'refresh-1' },
    });
    expect(server.calls[1].headers.Authorization).toBeUndefined();
    expect(server.calls[2].headers.Authorization).toBe('Bearer access-2');
    expect(tokens.current()).toEqual(NEW);
  });

  it('retries only once', async () => {
    const { server, client } = setup();
    server.error(401, 'token_not_valid').json(200, NEW).error(401, 'token_not_valid');
    await expect(failure(client.request('auth/me/'))).resolves.toMatchObject({ status: 401 });
    expect(server.calls).toHaveLength(3);
  });

  it('shares one refresh between requests that fail together', async () => {
    const { server, client } = setup();
    server
      .error(401, 'token_not_valid')
      .error(401, 'token_not_valid')
      .json(200, NEW)
      .json(200, { n: 1 })
      .json(200, { n: 2 });

    await Promise.all([client.request('a/'), client.request('b/')]);

    const refreshes = server.calls.filter((c) => c.url.endsWith('auth/token/refresh/'));
    expect(refreshes).toHaveLength(1);
  });

  it('only retries when the tokens were already refreshed meanwhile', async () => {
    const { server, client, tokens } = setup();
    server
      .answer(() => {
        // Someone else refreshed while this request was on its way.
        void tokens.write(NEW);
        return { status: 401, body: {} };
      })
      .json(200, { ok: true });

    await expect(client.request('auth/me/')).resolves.toEqual({ ok: true });

    expect(server.calls).toHaveLength(2);
    expect(server.calls[1].headers.Authorization).toBe('Bearer access-2');
  });

  it('ends the session when the refresh token is rejected', async () => {
    const { server, client, tokens, expired } = setup();
    server.error(401, 'token_not_valid').error(401, 'token_not_valid');

    await expect(failure(client.request('auth/me/'))).resolves.toMatchObject({ status: 401 });

    expect(tokens.current()).toBeNull();
    expect(expired).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['the network is down', (s: ReturnType<typeof createFakeFetch>) => s.offline(), null],
    ['the server is broken', (s: ReturnType<typeof createFakeFetch>) => s.error(503, 'x'), 503],
  ])('keeps the session when the refresh fails because %s', async (_, fail, status) => {
    const { server, client, tokens, expired } = setup();
    server.error(401, 'token_not_valid');
    fail(server);

    await expect(failure(client.request('auth/me/'))).resolves.toMatchObject({ status });

    expect(tokens.current()).toEqual(OLD);
    expect(expired).not.toHaveBeenCalled();
  });

  it('does not bring tokens back after signing out during a refresh', async () => {
    const { server, client, tokens } = setup();
    const refresh = deferred<{ status: number; body: unknown }>();
    server.error(401, 'token_not_valid').later(refresh.promise);

    const request = failure(client.request('auth/me/'));
    await new Promise((r) => setTimeout(r, 0));
    await tokens.clear();
    refresh.resolve({ status: 200, body: NEW });
    await request;

    expect(tokens.current()).toBeNull();
    expect(server.calls).toHaveLength(2);
  });

  it('does not refresh for a request without auth', async () => {
    const { server, client, expired } = setup();
    server.error(401, 'no_active_account');
    await expect(
      failure(client.request('auth/token/', { method: 'POST', auth: false })),
    ).resolves.toMatchObject({ code: 'no_active_account' });
    expect(server.calls).toHaveLength(1);
    expect(expired).not.toHaveBeenCalled();
  });

  it('does not try to refresh without a stored token', async () => {
    const { server, client, expired } = setup(createMemoryTokenStore());
    server.error(401, 'not_authenticated');
    await failure(client.request('auth/me/'));
    expect(server.calls).toHaveLength(1);
    expect(expired).not.toHaveBeenCalled();
  });

  it('stops telling a listener that unsubscribed', async () => {
    const { server, client } = setup();
    const listener = jest.fn();
    client.onSessionExpired(listener)();
    server.error(401, 'x').error(401, 'x');
    await failure(client.request('auth/me/'));
    expect(listener).not.toHaveBeenCalled();
  });
});
