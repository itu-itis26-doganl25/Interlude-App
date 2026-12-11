import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../src/app/AppRoutes';
import { SessionProvider } from '../../src/auth/SessionContext';
import * as authApi from '../../src/features/auth/api';
import { pendingEventsKey } from '../../src/lib/analytics/eventQueue';

vi.mock('../../src/features/auth/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/features/auth/api')>()),
  me: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  register: vi.fn(),
}));
const api = vi.mocked(authApi);

function openSignedIn(path = '/profile') {
  return render(
    <SessionProvider
      initialValue={{ status: 'authenticated', role: 'listener', userId: '7', username: 'sude' }}
    >
      <MemoryRouter initialEntries={[path]}>
        <AppRoutes />
      </MemoryRouter>
    </SessionProvider>,
  );
}

afterEach(() => {
  vi.resetAllMocks();
});

describe('sign out in the navigation (FR-07)', () => {
  it('shows who is signed in', () => {
    openSignedIn();
    expect(screen.getByText('sude')).toBeInTheDocument();
  });

  it('signs out and sends the user from a protected page to the login page', async () => {
    api.logout.mockResolvedValue();
    openSignedIn();

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('heading', { name: 'Sign in', level: 1 })).toBeInTheDocument();
    expect(api.logout).toHaveBeenCalled();
  });

  it('still signs out on this device when the request fails', async () => {
    api.logout.mockRejectedValue(new Error('network down'));
    openSignedIn();

    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('heading', { name: 'Sign in', level: 1 })).toBeInTheDocument();
  });
});
describe('Analytics cleanup on sign out', () => {
  it.each([false, true])(
    'clears only the current user buffer even if logout fails: %s',
    async (fails) => {
      const currentKey = pendingEventsKey('7');
      const otherKey = pendingEventsKey('8');

      let clearedBeforeLogout = false;

      api.logout.mockImplementation(async () => {
        clearedBeforeLogout =
          localStorage.getItem(currentKey) === null;

        if (fails) throw new Error('Network unavailable.');
      });

      openSignedIn();

      const buffered = JSON.stringify([{
        song: 12,
        event_type: 'play',
        client_event_id: 'pending-event',
      }]);

      localStorage.setItem(currentKey, buffered);
      localStorage.setItem(otherKey, buffered);

      try {
        fireEvent.click(screen.getByRole('button', {
          name: 'Sign out',
        }));

        await screen.findByRole('heading', {
          name: 'Sign in',
          level: 1,
        });

        expect(clearedBeforeLogout).toBe(true);
        expect(localStorage.getItem(currentKey)).toBeNull();
        expect(localStorage.getItem(otherKey)).toBe(buffered);
      } finally {
        localStorage.removeItem(currentKey);
        localStorage.removeItem(otherKey);
      }
    },
  );
});