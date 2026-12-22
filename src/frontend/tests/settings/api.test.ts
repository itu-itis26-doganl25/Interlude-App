import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  changeEmail, changePassword, deleteAccount, getSettings, updateSettings,
} from '../../src/features/settings/api';

function mockFetch(status = 200, payload: unknown = {}) {
  const fetchMock = vi.fn<typeof fetch>(async () => new Response(
    status === 204 ? null : JSON.stringify(payload),
    { status, headers: { 'Content-Type': 'application/json' } },
  ));
  vi.stubGlobal('fetch', fetchMock);
  return fetchMock;
}

function call(fetchMock: ReturnType<typeof mockFetch>, index = 0) {
  const [input, init] = fetchMock.mock.calls[index];
  return {
    path: new URL(String(input), 'http://test').pathname,
    method: init?.method,
    body: init?.body ? JSON.parse(String(init.body)) : undefined,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('settings api', () => {
  it('reads and saves settings', async () => {
    const fetchMock = mockFetch();
    await getSettings();
    await updateSettings({ show_listening_now: false });

    expect(call(fetchMock, 0)).toMatchObject({ path: '/api/me/privacy/', method: 'GET' });
    expect(call(fetchMock, 1)).toEqual({ path: '/api/me/privacy/', method: 'PATCH', body: { show_listening_now: false } });
  });

  it('changes the e-mail address', async () => {
    const fetchMock = mockFetch();
    await changeEmail('new@example.com', 'pw');

    expect(call(fetchMock)).toEqual({
      path: '/api/auth/email/', method: 'POST', body: { email: 'new@example.com', password: 'pw' },
    });
  });

  it('changes the password', async () => {
    const fetchMock = mockFetch(204);
    await changePassword('old-pass', 'N3w-secret!');

    expect(call(fetchMock)).toEqual({
      path: '/api/auth/password/', method: 'POST',
      body: { current_password: 'old-pass', new_password: 'N3w-secret!' },
    });
  });

  it('sends the password when deleting the account', async () => {
    const fetchMock = mockFetch(204);
    await deleteAccount('pw');

    expect(call(fetchMock)).toEqual({ path: '/api/auth/me/', method: 'DELETE', body: { password: 'pw' } });
  });
});