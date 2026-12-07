import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../../src/app/AppRoutes';
import { SessionProvider } from '../../src/auth/SessionContext';
import * as authApi from '../../src/features/auth/api';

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
