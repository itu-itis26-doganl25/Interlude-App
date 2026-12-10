import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '../../src/auth/SessionContext';
import type { Session } from '../../src/auth/SessionContext';
import * as authApi from '../../src/features/auth/api';
import { LoginPage } from '../../src/features/auth/LoginPage';
import { RegisterPage } from '../../src/features/auth/RegisterPage';
import { ApiError } from '../../src/lib/api/client';

// Keep the real getFieldErrors; replace only the network calls.
vi.mock('../../src/features/auth/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/features/auth/api')>()),
  me: vi.fn(),
  login: vi.fn(),
  logout: vi.fn(),
  register: vi.fn(),
}));
const api = vi.mocked(authApi);

function openRegister(session: Session = { status: 'guest' }) {
  return render(
    <SessionProvider initialValue={session}>
      <MemoryRouter initialEntries={['/register']}>
        <Routes>
          <Route path="/register" element={<RegisterPage />} />
          <Route path="/login" element={<LoginPage />} />
          <Route path="/" element={<p>Home page</p>} />
        </Routes>
      </MemoryRouter>
    </SessionProvider>,
  );
}

function fill(username: string, email: string, password: string) {
  fireEvent.change(screen.getByLabelText('Username'), { target: { value: username } });
  fireEvent.change(screen.getByLabelText('E-mail'), { target: { value: email } });
  fireEvent.change(screen.getByLabelText('Password'), { target: { value: password } });
}

function submit() {
  fireEvent.click(screen.getByRole('button', { name: 'Create account' }));
}

afterEach(() => {
  vi.resetAllMocks();
});

describe('RegisterPage (FR-03, FR-04)', () => {
  it('registers a listener and continues to sign in', async () => {
    api.register.mockResolvedValue({ id: 1, username: 'şevval', email: 'sevval@example.com', role: 'listener' });
    openRegister();

    fill('şevval', 'sevval@example.com', 'Secret123!');
    submit();

    expect(await screen.findByRole('status')).toHaveTextContent('Your account is ready');
    expect(screen.getByLabelText('E-mail')).toHaveValue('sevval@example.com');
    expect(api.register).toHaveBeenCalledWith({
      username: 'şevval',
      email: 'sevval@example.com',
      password: 'Secret123!',
      role: 'listener',
    });
  });

  it('registers a musician', async () => {
    api.register.mockResolvedValue({ id: 2, username: 'band', email: 'band@example.com', role: 'musician' });
    openRegister();

    fill('band', 'band@example.com', 'Secret123!');
    fireEvent.click(screen.getByRole('radio', { name: /Musician/ }));
    submit();

    await screen.findByRole('status');
    expect(api.register).toHaveBeenCalledWith(expect.objectContaining({ role: 'musician' }));
  });

  it('shows server errors under the related fields', async () => {
    api.register.mockRejectedValue(
      new ApiError(400, 'email: taken; password: too common', {
        error: {
          code: 'validation_error',
          message: 'email: taken; password: too common',
          fields: {
            email: ['A user with this email already exists.'],
            password: ['This password is too common.'],
          },
        },
      }),
    );
    openRegister();

    fill('sude', 'sude@example.com', 'password123');
    submit();

    expect(await screen.findByText('A user with this email already exists.')).toBeInTheDocument();
    expect(screen.getByText('This password is too common.')).toBeInTheDocument();
    expect(screen.getByLabelText('E-mail')).toHaveAttribute('aria-invalid', 'true');
  });

  it('falls back to one message when the server sends no field errors', async () => {
    api.register.mockRejectedValue(new ApiError(400, 'email: A user with this email already exists.'));
    openRegister();

    fill('sude', 'sude@example.com', 'Secret123!');
    submit();

    expect(await screen.findByRole('alert')).toHaveTextContent('A user with this email already exists.');
  });

  it('checks the form before calling the API', () => {
    openRegister();

    fill('', 'not-an-email', 'short');
    submit();

    expect(screen.getByText('Choose a username.')).toBeInTheDocument();
    expect(screen.getByText('Enter a valid e-mail address.')).toBeInTheDocument();
    expect(screen.getByText('Use at least 8 characters.')).toBeInTheDocument();
    expect(api.register).not.toHaveBeenCalled();
  });

  it('sends a user who is already signed in home', () => {
    openRegister({ status: 'authenticated', role: 'listener', userId: '7' });

    expect(screen.getByText('Home page')).toBeInTheDocument();
  });
});
