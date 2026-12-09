import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '../../src/auth/SessionContext';
import type { Session } from '../../src/auth/SessionContext';
import * as authApi from '../../src/features/auth/api';
import { LoginPage } from '../../src/features/auth/LoginPage';
import { ApiError } from '../../src/lib/api/client';

vi.mock('../../src/features/auth/api', () => ({ me: vi.fn(), login: vi.fn(), logout: vi.fn() }));
const api = vi.mocked(authApi);

const user = { id: 7, username: 'sude', email: 'sude@example.com', role: 'listener' as const };

function openLogin(state?: unknown, session: Session = { status: 'guest' }) {
  return render(
    <SessionProvider initialValue={session}>
      <MemoryRouter initialEntries={[{ pathname: '/login', state }]}>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<p>Home page</p>} />
          <Route path="/profile" element={<p>Profile page</p>} />
        </Routes>
      </MemoryRouter>
    </SessionProvider>,
  );
}

function fillAndSubmit(email: string, password: string) {
  fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
  fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));
}

afterEach(() => {
  vi.resetAllMocks();
});

describe('LoginPage (FR-05, FR-06)', () => {
  it('signs in and returns to the page the user came from', async () => {
    api.login.mockResolvedValue(user);
    openLogin({ from: '/profile' });

    fillAndSubmit('sude@example.com', 'Secret123!');

    expect(await screen.findByText('Profile page')).toBeInTheDocument();
    expect(api.login).toHaveBeenCalledWith({ email: 'sude@example.com', password: 'Secret123!' });
  });

  it('goes home when there is no previous page', async () => {
    api.login.mockResolvedValue(user);
    openLogin();

    fillAndSubmit('sude@example.com', 'Secret123!');

    expect(await screen.findByText('Home page')).toBeInTheDocument();
  });

  it('ignores a redirect that points to another website', async () => {
    api.login.mockResolvedValue(user);
    openLogin({ from: '//evil.example.com' });

    fillAndSubmit('sude@example.com', 'Secret123!');

    expect(await screen.findByText('Home page')).toBeInTheDocument();
  });

  it('shows one generic message for wrong credentials', async () => {
    api.login.mockRejectedValue(
      new ApiError(400, 'Invalid username or password.', undefined, 'validation_error'),
    );
    openLogin();

    fillAndSubmit('sude@example.com', 'wrong');

    expect(await screen.findByRole('alert')).toHaveTextContent('Incorrect e-mail or password.');
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('asks for missing fields without calling the API', () => {
    openLogin();

    fireEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(screen.getByText('Enter your e-mail address.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
    expect(api.login).not.toHaveBeenCalled();
  });

  it('welcomes a newly registered user and fills in their e-mail', () => {
    openLogin({ registered: true, email: 'new@example.com' });

    expect(screen.getByRole('status')).toHaveTextContent('Your account is ready');
    expect(screen.getByLabelText('E-mail')).toHaveValue('new@example.com');
  });

  it('sends a user who is already signed in away from the login page', () => {
    openLogin(undefined, { status: 'authenticated', role: 'listener', userId: '7' });

    expect(screen.getByText('Home page')).toBeInTheDocument();
  });
});
