import { afterEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../src/lib/api/client';
import { getFieldErrors, login, logout, me, register } from '../../src/features/auth/api';

const user = { id: 1, username: 'sude', email: 'sude@example.com', role: 'listener' };

function mockFetch(payload: unknown, status = 200) {
  const fetchMock = vi.fn<typeof fetch>(async () =>
    new Response(status === 204 ? null : JSON.stringify(payload), {
      status,
      headers: { 'Content-Type': 'application/json' },
    }),
  );
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('auth api', () => {
  it('logs in by sending the e-mail in the username field', async () => {
    const fetchMock = mockFetch(user);

    await expect(login({ email: 'sude@example.com', password: 'Secret123!' })).resolves.toEqual(user);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/auth/login/');
    expect(init?.method).toBe('POST');
    expect(JSON.parse(String(init?.body))).toEqual({
      username: 'sude@example.com',
      password: 'Secret123!',
    });
  });

  it('registers a musician', async () => {
    const payload = { username: 'band', email: 'band@example.com', password: 'Secret123!', role: 'musician' as const };
    const fetchMock = mockFetch({ ...user, ...payload, password: undefined }, 201);

    await register(payload);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/auth/register/');
    expect(JSON.parse(String(init?.body))).toEqual(payload);
  });

  it('logs out', async () => {
    const fetchMock = mockFetch(null, 204);

    await expect(logout()).resolves.toBeUndefined();

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/auth/logout/');
    expect(init?.method).toBe('POST');
  });

  it('returns the current user from me()', async () => {
    mockFetch(user);
    await expect(me()).resolves.toEqual(user);
  });

  it('returns null from me() when nobody is logged in', async () => {
    mockFetch({ error: { code: 'not_authenticated', message: 'Not logged in.' } }, 401);
    await expect(me()).resolves.toBeNull();
  });

  it('still throws other errors from me()', async () => {
    mockFetch({ error: { code: 'server_error', message: 'Boom.' } }, 500);
    await expect(me()).rejects.toBeInstanceOf(ApiError);
  });
});

describe('getFieldErrors', () => {
  it('reads field errors from the shared error format', () => {
    const error = new ApiError(400, 'email: taken', {
      error: { code: 'validation_error', message: 'email: taken', fields: { email: ['taken'] } },
    });
    expect(getFieldErrors(error)).toEqual({ email: ['taken'] });
  });

  it('returns null when there are no field errors', () => {
    const error = new ApiError(400, 'email: taken', {
      error: { code: 'validation_error', message: 'email: taken' },
    });
    expect(getFieldErrors(error)).toBeNull();
    expect(getFieldErrors(new Error('network'))).toBeNull();
  });
});
