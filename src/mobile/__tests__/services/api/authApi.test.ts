import { AuthError } from '@/services/authService';
import { createApiAuthService } from '@/services/api/authApi';
import { createHttpClient } from '@/services/api/httpClient';
import { createFakeFetch } from '../../helpers/fakeFetch';
import { createMemoryStorage } from '../../helpers/memoryStorage';
import { createMemoryTokenStore } from '../../helpers/memoryTokenStore';

const USER_KEY = 'interlude.user';
const TOKENS = { access: 'access-1', refresh: 'refresh-1' };
const dto = {
  id: 7,
  username: 'ayse',
  email: 'ayse@test.com',
  role: 'listener',
  display_name: 'Ayşe',
  avatar_url: null,
  created_at: '2026-12-01T10:00:00+03:00',
};
const user = {
  id: '7',
  email: 'ayse@test.com',
  displayName: 'Ayşe',
  avatarUrl: null,
  role: 'listener',
  createdAt: '2026-12-01T10:00:00+03:00',
};
const signUpPayload = {
  email: ' ayse@test.com ',
  password: 'password123',
  displayName: 'Ayşe',
  role: 'listener' as const,
};

function setup(options: { signedIn?: boolean; cached?: boolean } = {}) {
  const { signedIn = false, cached = signedIn } = options;
  const server = createFakeFetch();
  const tokens = createMemoryTokenStore(signedIn ? TOKENS : null);
  const storage = createMemoryStorage(cached ? { [USER_KEY]: JSON.stringify(user) } : {});
  const http = createHttpClient({ baseUrl: 'https://api.test', tokens, fetch: server.fetch });
  const auth = createApiAuthService({ http, tokens, storage });
  return { server, tokens, storage, http, auth };
}

const code = async (promise: Promise<unknown>) => {
  const error = await promise.then(
    () => null,
    (e: unknown) => e,
  );
  expect(error).toBeInstanceOf(AuthError);
  return (error as AuthError).code;
};

describe('login', () => {
  it('sends the e-mail as the username and keeps the tokens and the user', async () => {
    const { server, tokens, storage, auth } = setup();
    server.json(200, { ...TOKENS, user: dto });

    const session = await auth.login({ email: ' ayse@test.com ', password: 'password123' });

    expect(server.calls[0]).toMatchObject({
      url: 'https://api.test/api/auth/token/',
      method: 'POST',
      body: { username: 'ayse@test.com', password: 'password123' },
    });
    expect(session).toEqual({ user, accessToken: 'access-1' });
    expect(tokens.current()).toEqual(TOKENS);
    expect(storage.read(USER_KEY)).toEqual(user);
  });

  it('reports wrong credentials', async () => {
    const { server, auth } = setup();
    server.error(401, 'no_active_account');
    await expect(code(auth.login({ email: 'a@b.co', password: 'x' }))).resolves.toBe(
      'INVALID_CREDENTIALS',
    );
  });

  it('reports a network problem', async () => {
    const { server, auth } = setup();
    server.offline();
    await expect(code(auth.login({ email: 'a@b.co', password: 'x' }))).resolves.toBe('NETWORK');
  });

  it('reports other failures as unknown', async () => {
    const { server, auth } = setup();
    server.error(500, 'server_error');
    await expect(code(auth.login({ email: 'a@b.co', password: 'x' }))).resolves.toBe('UNKNOWN');
  });
});

describe('signUp', () => {
  it('registers and then signs in', async () => {
    const { server, tokens, auth } = setup();
    server.json(201, dto).json(200, { ...TOKENS, user: dto });

    const session = await auth.signUp(signUpPayload);

    expect(server.calls[0]).toMatchObject({
      url: 'https://api.test/api/auth/register/',
      body: {
        email: 'ayse@test.com',
        password: 'password123',
        role: 'listener',
        display_name: 'Ayşe',
      },
    });
    expect(server.calls[1].url).toBe('https://api.test/api/auth/token/');
    expect(session.user).toEqual(user);
    expect(tokens.current()).toEqual(TOKENS);
  });

  it('reports a taken e-mail', async () => {
    const { server, auth } = setup();
    server.error(400, 'validation_error', 'email: A user with this e-mail already exists.', {
      email: ['A user with this e-mail already exists.'],
    });
    await expect(code(auth.signUp(signUpPayload))).resolves.toBe('EMAIL_TAKEN');
  });

  it('passes on what the server says about the password', async () => {
    const { server, auth } = setup();
    server.error(400, 'validation_error', 'password: This password is too common.', {
      password: ['This password is too common.'],
    });
    await expect(auth.signUp(signUpPayload)).rejects.toMatchObject({
      code: 'VALIDATION',
      message: 'This password is too common.',
    });
  });

  it('reports a network problem when signing in after registering fails', async () => {
    const { server, tokens, auth } = setup();
    server.json(201, dto).offline();
    await expect(code(auth.signUp(signUpPayload))).resolves.toBe('NETWORK');
    expect(tokens.current()).toBeNull();
  });
});

describe('restoreSession', () => {
  it('has no session without tokens and asks nothing', async () => {
    const { server, auth } = setup();
    await expect(auth.restoreSession()).resolves.toBeNull();
    expect(server.calls).toHaveLength(0);
  });

  it('checks the session with the server and updates the stored user', async () => {
    const { server, storage, auth } = setup({ signedIn: true });
    server.json(200, { ...dto, display_name: 'New name' });

    const session = await auth.restoreSession();

    expect(server.calls[0].url).toBe('https://api.test/api/auth/me/');
    expect(session?.user.displayName).toBe('New name');
    expect(storage.read(USER_KEY).displayName).toBe('New name');
  });

  it.each([
    ['offline', (s: ReturnType<typeof createFakeFetch>) => s.offline()],
    ['the server is down', (s: ReturnType<typeof createFakeFetch>) => s.text(503, 'down')],
    ['the app is stopped', (s: ReturnType<typeof createFakeFetch>) => s.text(404, '<html>')],
  ])('stays signed in when %s', async (_, fail) => {
    const { server, tokens, auth } = setup({ signedIn: true });
    fail(server);
    await expect(auth.restoreSession()).resolves.toEqual({ user, accessToken: 'access-1' });
    expect(tokens.current()).toEqual(TOKENS);
  });

  it('has no session offline without a stored user, but keeps the tokens', async () => {
    const { server, tokens, auth } = setup({ signedIn: true, cached: false });
    server.offline();
    await expect(auth.restoreSession()).resolves.toBeNull();
    expect(tokens.current()).toEqual(TOKENS);
  });

  it('forgets a session the server no longer accepts', async () => {
    const { server, tokens, storage, auth } = setup({ signedIn: true });
    server.error(401, 'token_not_valid').error(401, 'token_not_valid');

    await expect(auth.restoreSession()).resolves.toBeNull();

    expect(tokens.current()).toBeNull();
    expect(storage.data.has(USER_KEY)).toBe(false);
  });
});

describe('logout', () => {
  it('gives up the refresh token and forgets the session', async () => {
    const { server, tokens, storage, auth } = setup({ signedIn: true });
    server.json(200, {});

    await auth.logout();

    expect(server.calls[0]).toMatchObject({
      url: 'https://api.test/api/auth/token/logout/',
      method: 'POST',
      body: { refresh: 'refresh-1' },
    });
    expect(tokens.current()).toBeNull();
    expect(storage.data.has(USER_KEY)).toBe(false);
  });

  it('forgets the session even offline', async () => {
    const { server, tokens, storage, auth } = setup({ signedIn: true });
    server.offline();
    await expect(auth.logout()).resolves.toBeUndefined();
    expect(tokens.current()).toBeNull();
    expect(storage.data.has(USER_KEY)).toBe(false);
  });
});

describe('deleteAccount', () => {
  it('sends the password and forgets the session', async () => {
    const { server, tokens, storage, auth } = setup({ signedIn: true });
    server.empty(204);

    await auth.deleteAccount('password123');

    expect(server.calls[0]).toMatchObject({
      url: 'https://api.test/api/auth/me/',
      method: 'DELETE',
      body: { password: 'password123' },
    });
    expect(tokens.current()).toBeNull();
    expect(storage.data.has(USER_KEY)).toBe(false);
  });

  it('keeps the session when the password is wrong', async () => {
    const { server, tokens, auth } = setup({ signedIn: true });
    server.error(400, 'validation_error', 'password: Incorrect password.', {
      password: ['Incorrect password.'],
    });
    await expect(code(auth.deleteAccount('nope'))).resolves.toBe('INVALID_CREDENTIALS');
    expect(tokens.current()).toEqual(TOKENS);
  });

  it('keeps the session when offline', async () => {
    const { server, tokens, auth } = setup({ signedIn: true });
    server.offline();
    await expect(code(auth.deleteAccount('password123'))).resolves.toBe('NETWORK');
    expect(tokens.current()).toEqual(TOKENS);
  });
});

describe('onSessionExpired', () => {
  it('tells the listener and forgets the stored user', async () => {
    const { server, storage, http, auth } = setup({ signedIn: true });
    const listener = jest.fn();
    auth.onSessionExpired(listener);
    server.error(401, 'token_not_valid').error(401, 'token_not_valid');

    await expect(http.request('library/')).rejects.toBeDefined();

    expect(listener).toHaveBeenCalledTimes(1);
    expect(storage.data.has(USER_KEY)).toBe(false);
  });

  it('can be unsubscribed', async () => {
    const { server, http, auth } = setup({ signedIn: true });
    const listener = jest.fn();
    auth.onSessionExpired(listener)();
    server.error(401, 'token_not_valid').error(401, 'token_not_valid');
    await expect(http.request('library/')).rejects.toBeDefined();
    expect(listener).not.toHaveBeenCalled();
  });
});
