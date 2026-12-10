import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider, useSession } from '../../src/auth/SessionContext';
import * as authApi from '../../src/features/auth/api';
import type { User } from '../../src/features/auth/api';

vi.mock('../../src/features/auth/api', () => ({
  me: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
}));
const api = vi.mocked(authApi);

const user: User = { id: 7, username: 'sude', email: 'sude@example.com', role: 'listener' };

function Probe() {
  const { session, login, logout } = useSession();
  return (
    <div>
      <p data-testid="status">{session.status}</p>
      {session.status === 'authenticated' && <p>{session.username}</p>}
      <button onClick={() => void login({ email: 'sude@example.com', password: 'Secret123!' })}>log in</button>
      <button onClick={() => void logout()}>log out</button>
    </div>
  );
}

afterEach(() => {
  vi.resetAllMocks();
});

describe('SessionProvider', () => {
  it('keeps a logged-in user after a refresh by asking /me', async () => {
    api.me.mockResolvedValue(user);
    render(<SessionProvider><Probe /></SessionProvider>);

    expect(screen.getByTestId('status')).toHaveTextContent('loading');
    expect(await screen.findByText('sude')).toBeInTheDocument();
    expect(screen.getByTestId('status')).toHaveTextContent('authenticated');
  });

  it('becomes a guest when nobody is logged in', async () => {
    api.me.mockResolvedValue(null);
    render(<SessionProvider><Probe /></SessionProvider>);

    expect(await screen.findByText('guest')).toBeInTheDocument();
  });

  it('becomes a guest when the session check fails', async () => {
    api.me.mockRejectedValue(new Error('network down'));
    render(<SessionProvider><Probe /></SessionProvider>);

    expect(await screen.findByText('guest')).toBeInTheDocument();
  });

  it('logs in and stores the user', async () => {
    api.me.mockResolvedValue(null);
    api.login.mockResolvedValue(user);
    render(<SessionProvider><Probe /></SessionProvider>);
    await screen.findByText('guest');

    fireEvent.click(screen.getByRole('button', { name: 'log in' }));

    expect(await screen.findByText('sude')).toBeInTheDocument();
    expect(api.login).toHaveBeenCalledWith({ email: 'sude@example.com', password: 'Secret123!' });
  });

  it('logs out and becomes a guest', async () => {
    api.me.mockResolvedValue(user);
    api.logout.mockResolvedValue();
    render(<SessionProvider><Probe /></SessionProvider>);
    await screen.findByText('sude');

    fireEvent.click(screen.getByRole('button', { name: 'log out' }));

    expect(await screen.findByText('guest')).toBeInTheDocument();
    expect(api.logout).toHaveBeenCalled();
  });

  it('does not call /me when a test passes an initial session', () => {
    render(<SessionProvider initialValue={{ status: 'guest' }}><Probe /></SessionProvider>);

    expect(screen.getByTestId('status')).toHaveTextContent('guest');
    expect(api.me).not.toHaveBeenCalled();
  });
});