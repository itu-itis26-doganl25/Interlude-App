import { render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../src/app/AppRoutes';
import { SessionProvider } from '../src/auth/SessionContext';
import type { AccountRole, Session } from '../src/auth/SessionContext';


// Profile pages load their data; here they stay in the loading state, since this file only checks routing.
vi.mock('../src/features/profiles/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../src/features/profiles/api')>()),
  getMyProfile: vi.fn(() => new Promise(() => {})),
  getProfile: vi.fn(() => new Promise(() => {})),
}));

function openAt(path: string, role: AccountRole | null = 'listener') {
  const initialValue: Session = role
    ? { status: 'authenticated', role, userId: 'test' }
    : { status: 'guest' };
  return render(
    <SessionProvider initialValue={initialValue}>
      <MemoryRouter initialEntries={[path]}><AppRoutes /></MemoryRouter>
    </SessionProvider>,
  );
}

describe('shared layout and routing (FR-01)', () => {
  it('renders header, navigation and reserved player bar', () => {
    openAt('/');
    expect(screen.getByRole('heading', { name: /find your rhythm/i })).toBeInTheDocument();
    expect(screen.getByRole('navigation', { name: 'Primary navigation' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Music player' })).toBeInTheDocument();
  });

  it.each([
    ['/catalogue', 'Music catalogue'],
    ['/rooms', 'Listening rooms'],
    ['/rooms/example-room', 'Room not found'],
    //['/profile', 'My profile'],
    ['/playlists', 'My playlists'],
    ['/playlists/id', 'Playlist not found'],
    ['/profile/followers', 'Followers'],
    ['/profile/following', 'Following'],
    //['/users/id', 'User profile'],
    ['/musicians/id/report', 'Report copyright concern'],
    ['/tracks/abc', 'Track not found'],
    ['/albums/abc', 'Album not found'],
  ])('listener can navigate to %s', (path, title) => {
    openAt(path);
    expect(screen.getByRole('heading', { name: title, level: 1 })).toBeInTheDocument();
  });

  it.each(['/profile', '/users/7', '/musicians/12'])('listener can open the profile page at %s', (path) => {
    openAt(path);
    expect(screen.getByRole('status')).toHaveTextContent('Loading profile');
  });

  it('preserves search parameters', () => {
    const fetchMock = vi.fn(async () => new Response('{}', { status: 500 }));
    vi.stubGlobal('fetch', fetchMock);
    openAt('/search?q=indie%20rock');
    expect(screen.getByRole('heading', { name: 'Search music', level: 1 })).toBeInTheDocument();
    const [url] = fetchMock.mock.calls[0] as unknown as [string];
    expect(new URL(url, 'http://test').searchParams.get('q')).toBe('indie rock');
    vi.unstubAllGlobals();
  });

  it('hides musician dashboard from listener navigation and redirects direct access', () => {
    openAt('/dashboard', 'listener');
    expect(screen.getByRole('heading', { name: /find your rhythm/i })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Musician dashboard' })).not.toBeInTheDocument();
  });

  it('allows musician dashboard and shows its navigation link', () => {
    openAt('/dashboard', 'musician');
    expect(screen.getByRole('heading', { name: 'Musician dashboard', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Musician dashboard' })).toBeInTheDocument();
  });

  it('exposes admin reports only to admin', () => {
    openAt('/admin/reports', 'admin');
    expect(screen.getByRole('heading', { name: 'Copyright reports', level: 1 })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Copyright reports' })).toBeInTheDocument();
  });

  it('redirects a listener away from admin reports', () => {
    openAt('/admin/reports', 'listener');
    expect(screen.getByRole('heading', { name: /find your rhythm/i })).toBeInTheDocument();
  });

  it('redirects guests to the login page for protected routes', () => {
    openAt('/rooms', null);
    expect(screen.getByRole('heading', { name: 'Sign in', level: 1 })).toBeInTheDocument();
    expect(screen.queryByRole('navigation', { name: 'Primary navigation' })).not.toBeInTheDocument();
  });

  it('shows registration page to guests', () => {
    openAt('/register', null);
    expect(screen.getByRole('heading', { name: 'Create an account', level: 1 })).toBeInTheDocument();
  });

  it('shows a fallback for unknown routes', () => {
    openAt('/unknown-page');
    expect(screen.getByRole('heading', { name: /that track is missing/i })).toBeInTheDocument();
  });
});
