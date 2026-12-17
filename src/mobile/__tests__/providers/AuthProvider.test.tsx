import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { AuthProvider, useAuth } from '@/providers/AuthProvider';
import { authService } from '@/services';
import { makeUser } from '../helpers/fixtures';
import { deferred } from '../helpers/deferred';

jest.mock('@/services', () => ({
  ...jest.requireActual('@/services'),
  authService: {
    login: jest.fn(),
    signUp: jest.fn(),
    logout: jest.fn(),
    deleteAccount: jest.fn(),
    restoreSession: jest.fn(),
    onSessionExpired: jest.fn(),
  },
}));

const svc = authService as jest.Mocked<typeof authService>;
const session = { user: makeUser(), accessToken: 'token' };
const wrapper = ({ children }: { children: React.ReactNode }) => <AuthProvider>{children}</AuthProvider>;
const creds = { email: 'taha@test.com', password: 'password123' };

beforeEach(() => {
  svc.restoreSession.mockResolvedValue(null);
  svc.logout.mockResolvedValue(undefined);
  svc.deleteAccount.mockResolvedValue(undefined);
  svc.onSessionExpired.mockReturnValue(() => {});
});

describe('AuthProvider', () => {
  it('starts as loading, then becomes unauthenticated without a stored session', async () => {
    const d = deferred<typeof session | null>();
    svc.restoreSession.mockReturnValue(d.promise);
    const { result } = await renderHook(() => useAuth(), { wrapper });
    expect(result.current.status).toBe('loading');
    await act(async () => {
      d.resolve(null);
    });
    await waitFor(() => expect(result.current.status).toBe('unauthenticated'));
    expect(result.current.user).toBeNull();
  });

  it('restores a stored session on start', async () => {
    svc.restoreSession.mockResolvedValue(session);
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('authenticated'));
    expect(result.current.user).toEqual(session.user);
  });

  it('falls back to unauthenticated if restoring fails', async () => {
    svc.restoreSession.mockRejectedValue(new Error('boom'));
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('unauthenticated'));
  });

  it('logs in and exposes the user', async () => {
    svc.login.mockResolvedValue(session);
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('unauthenticated'));
    await act(async () => {
      await result.current.login(creds);
    });
    expect(svc.login).toHaveBeenCalledWith(creds);
    expect(result.current.status).toBe('authenticated');
    expect(result.current.user).toEqual(session.user);
  });

  it('rethrows login errors and stays unauthenticated', async () => {
    svc.login.mockRejectedValue(new Error('nope'));
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('unauthenticated'));
    await act(async () => {
      await expect(result.current.login(creds)).rejects.toThrow('nope');
    });
    expect(result.current.status).toBe('unauthenticated');
  });

  it('signs up and authenticates', async () => {
    svc.signUp.mockResolvedValue(session);
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('unauthenticated'));
    await act(async () => {
      await result.current.signUp({ ...creds, displayName: 'Taha', role: 'listener' });
    });
    expect(result.current.status).toBe('authenticated');
  });

  it('logs out', async () => {
    svc.restoreSession.mockResolvedValue(session);
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('authenticated'));
    await act(async () => {
      await result.current.logout();
    });
    expect(svc.logout).toHaveBeenCalled();
    expect(result.current.status).toBe('unauthenticated');
    expect(result.current.user).toBeNull();
  });

  it('deletes the account and signs out', async () => {
    svc.restoreSession.mockResolvedValue(session);
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('authenticated'));
    await act(async () => {
      await result.current.deleteAccount('password123');
    });
    expect(svc.deleteAccount).toHaveBeenCalledWith('password123');
    expect(result.current.status).toBe('unauthenticated');
  });

  it('shows an updated user without signing in again', async () => {
    svc.restoreSession.mockResolvedValue(session);
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('authenticated'));
    const updated = makeUser({ displayName: 'New name', avatarUrl: 'file:///me.jpg' });
    await act(async () => {
      result.current.updateUser(updated);
    });
    expect(result.current.user).toEqual(updated);
    expect(result.current.status).toBe('authenticated');
  });

  it('ignores an update that arrives after signing out', async () => {
    svc.restoreSession.mockResolvedValue(session);
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('authenticated'));
    // A save that was still running when the user logged out.
    const { updateUser } = result.current;
    await act(async () => {
      await result.current.logout();
    });
    await act(async () => {
      updateUser(session.user);
    });
    expect(result.current.user).toBeNull();
    expect(result.current.status).toBe('unauthenticated');
  });

  it('keeps the session if deleting the account fails', async () => {
    svc.restoreSession.mockResolvedValue(session);
    svc.deleteAccount.mockRejectedValue(new Error('server'));
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('authenticated'));
    await act(async () => {
      await expect(result.current.deleteAccount('password123')).rejects.toThrow('server');
    });
    expect(result.current.status).toBe('authenticated');
  });
});

describe('AuthProvider – expired session', () => {
  it('signs out when the session expires', async () => {
    let expire = () => {};
    svc.onSessionExpired.mockImplementation((listener) => {
      expire = listener;
      return () => {};
    });
    svc.restoreSession.mockResolvedValue(session);
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('authenticated'));
    await act(async () => {
      expire();
    });
    expect(result.current.status).toBe('unauthenticated');
    expect(result.current.user).toBeNull();
  });

  it('tells an expiry apart from signing out', async () => {
    let expire = () => {};
    svc.onSessionExpired.mockImplementation((listener) => {
      expire = listener;
      return () => {};
    });
    svc.restoreSession.mockResolvedValue(session);
    const { result } = await renderHook(() => useAuth(), { wrapper });
    await waitFor(() => expect(result.current.status).toBe('authenticated'));
    await act(async () => {
      expire();
    });
    expect(result.current.signedOut).toBe(false);
    await act(() => result.current.logout());
    expect(result.current.signedOut).toBe(true);
  });

  it('stops listening when it unmounts', async () => {
    const unsubscribe = jest.fn();
    svc.onSessionExpired.mockReturnValue(unsubscribe);
    const { unmount } = await renderHook(() => useAuth(), { wrapper });
    await unmount();
    expect(unsubscribe).toHaveBeenCalled();
  });
});

describe('useAuth', () => {
  it('throws when used outside the provider', async () => {
    const spy = jest.spyOn(console, 'error').mockImplementation(() => {});
    await expect(renderHook(() => useAuth())).rejects.toThrow('useAuth must be used inside <AuthProvider>');
    spy.mockRestore();
  });
});