// WBS-4.4: the follow button on profiles and search rows, the count links and the menu link.

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '../../src/auth/SessionContext';
import { Navigation } from '../../src/components/Navigation';
import { catalogueRoutes } from '../../src/features/catalogue/routes';
import type { SearchResponse } from '../../src/features/catalogue/api';
import * as followApi from '../../src/features/profiles/followApi';
import * as profileApi from '../../src/features/profiles/api';
import type { ListenerProfile, MusicianProfile } from '../../src/features/profiles/api';
import { ProfilePage } from '../../src/features/profiles/ProfilePage';
import { CatalogueTestPlayer } from '../catalogue/CatalogueTestPlayer';

vi.mock('../../src/features/profiles/followApi');
vi.mock('../../src/features/profiles/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/features/profiles/api')>()),
  getMyProfile: vi.fn(),
  getProfile: vi.fn(),
}));
vi.mock('../../src/features/playlists/PublicPlaylists', () => ({
  PublicPlaylists: () => null,
}));

const follow = vi.mocked(followApi);
const profiles = vi.mocked(profileApi);

const sudi = { id: 7, username: 'sudi', display_name: 'Sudi H', avatar_url: null, role: 'listener' as const };
const band = { id: 12, username: 'band', display_name: 'The Band', avatar_url: null, role: 'musician' as const };

const myProfile: ListenerProfile = {
  user: sudi, bio: '', links: [], is_me: true,
  follower_count: 1, following_count: 2, is_following: false,
  recently_played: [],
  followed_artists: [{ ...band, is_following: true }],
};

const bandProfile: MusicianProfile = {
  user: band, bio: '', links: [], is_me: false,
  follower_count: 40, following_count: 5, is_following: false,
  popular_songs: [], albums: [],
};

function openProfile(path: string) {
  return render(
    <SessionProvider initialValue={{ status: 'authenticated', role: 'listener', userId: '7' }}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/users/:userId" element={<ProfilePage />} />
          <Route path="/musicians/:musicianId" element={<ProfilePage />} />
        </Routes>
      </MemoryRouter>
    </SessionProvider>,
  );
}

afterEach(() => {
  cleanup();
  vi.resetAllMocks();
  vi.unstubAllGlobals();
});

describe('Follow button on profiles', () => {
  it('is on another person\'s profile and not on my own', async () => {
    profiles.getProfile.mockResolvedValue(bandProfile);
    openProfile('/musicians/12');
    expect(await screen.findByRole('button', { name: 'Follow The Band' })).toBeInTheDocument();
    cleanup();

    profiles.getMyProfile.mockResolvedValue(myProfile);
    openProfile('/profile');
    await screen.findByRole('heading', { name: 'Sudi H', level: 1 });
    expect(screen.queryByRole('button', { name: /^Follow Sudi/ })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Unfollow Sudi/ })).not.toBeInTheDocument();
  });

  it('shows "Unfollow" when the viewer already follows the person', async () => {
    profiles.getProfile.mockResolvedValue({ ...bandProfile, is_following: true });
    openProfile('/users/12');

    expect(await screen.findByRole('button', { name: 'Unfollow The Band' })).toBeInTheDocument();
  });

  it('raises the follower count at once and keeps the server\'s number', async () => {
    let finish!: (state: followApi.FollowState) => void;
    follow.followUser.mockReturnValue(new Promise((resolve) => { finish = resolve; }));
    profiles.getProfile.mockResolvedValue(bandProfile);
    openProfile('/users/12');

    fireEvent.click(await screen.findByRole('button', { name: 'Follow The Band' }));
    expect(screen.getByText('41 followers')).toBeInTheDocument();

    finish({ is_following: true, follower_count: 43 });
    expect(await screen.findByText('43 followers')).toBeInTheDocument();
  });

  it('lowers the follower count when unfollowing', async () => {
    follow.unfollowUser.mockResolvedValue({ is_following: false, follower_count: 39 });
    profiles.getProfile.mockResolvedValue({ ...bandProfile, is_following: true });
    openProfile('/users/12');

    fireEvent.click(await screen.findByRole('button', { name: 'Unfollow The Band' }));

    expect(screen.getByText('39 followers')).toBeInTheDocument();
  });

  it('puts the follower count back when the request fails', async () => {
    follow.followUser.mockRejectedValue(new Error('network down'));
    profiles.getProfile.mockResolvedValue(bandProfile);
    openProfile('/users/12');

    fireEvent.click(await screen.findByRole('button', { name: 'Follow The Band' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't update follow");
    expect(screen.getByText('40 followers')).toBeInTheDocument();
  });

  it('shows a button on each followed artist in my profile', async () => {
    profiles.getMyProfile.mockResolvedValue(myProfile);
    openProfile('/profile');

    expect(await screen.findByRole('button', { name: 'Unfollow The Band' })).toBeInTheDocument();
  });
});

describe('Follower and following counts', () => {
  it('link to my own lists on my profile', async () => {
    profiles.getMyProfile.mockResolvedValue(myProfile);
    openProfile('/profile');

    expect(await screen.findByRole('link', { name: '1 follower' })).toHaveAttribute('href', '/profile/followers');
    expect(screen.getByRole('link', { name: '2 following' })).toHaveAttribute('href', '/profile/following');
  });

  it('link to the lists of the person on someone else\'s profile', async () => {
    profiles.getProfile.mockResolvedValue(bandProfile);
    openProfile('/musicians/12');

    expect(await screen.findByRole('link', { name: '40 followers' })).toHaveAttribute('href', '/users/12/followers');
    expect(screen.getByRole('link', { name: '5 following' })).toHaveAttribute('href', '/users/12/following');
  });
});

describe('Follow button in search results', () => {
  const empty = { count: 0, results: [] };
  const response: SearchResponse = {
    query: 'rad', songs: empty, albums: empty, rooms: empty,
    artists: { count: 1, results: [{
      id: 5, username: 'radiohead', display_name: '', avatar_url: null, role: 'musician',
      is_following: true, song_count: 4,
    }] },
    users: { count: 1, results: [{
      id: 12, username: 'radfan', display_name: 'Rad Fan', avatar_url: null, role: 'listener',
      is_following: false,
    }] },
  };

  function openSearch() {
    vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify(response), {
      status: 200, headers: { 'Content-Type': 'application/json' },
    })));
    return render(
      <MemoryRouter initialEntries={['/search?q=rad']}>
        <CatalogueTestPlayer>
          <Routes>{catalogueRoutes}</Routes>
        </CatalogueTestPlayer>
      </MemoryRouter>,
    );
  }

  it('puts a follow button on people and artists', async () => {
    openSearch();

    const people = await screen.findByRole('list', { name: 'People' });
    expect(within(people).getByRole('button', { name: 'Follow Rad Fan' })).toBeInTheDocument();
    const artists = screen.getByRole('list', { name: 'Artists' });
    expect(within(artists).getByRole('button', { name: 'Unfollow radiohead' })).toBeInTheDocument();
  });

  it('keeps the name links and the details of the rows', async () => {
    openSearch();

    // The display name is the link; without one, the username (WBS-4.7)
    expect(await screen.findByRole('link', { name: 'Rad Fan' })).toHaveAttribute('href', '/users/12');
    expect(screen.getByRole('link', { name: 'radiohead' })).toHaveAttribute('href', '/musicians/5');
    expect(screen.getByText('@radfan · Listener')).toBeInTheDocument();
    expect(screen.getByText('@radiohead · Artist · 4 songs')).toBeInTheDocument();
  });

  it('follows a person from the results', async () => {
    follow.followUser.mockResolvedValue({ is_following: true, follower_count: 1 });
    openSearch();

    fireEvent.click(await screen.findByRole('button', { name: 'Follow Rad Fan' }));

    expect(follow.followUser).toHaveBeenCalledWith(12);
    expect(await screen.findByRole('button', { name: 'Unfollow Rad Fan' })).toBeInTheDocument();
  });
});

describe('Friends link in the menu', () => {
  it('opens the friends page', () => {
    render(
      <SessionProvider initialValue={{ status: 'authenticated', role: 'listener', userId: '7' }}>
        <MemoryRouter>
          <Navigation />
        </MemoryRouter>
      </SessionProvider>,
    );

    expect(screen.getByRole('link', { name: 'Friends' })).toHaveAttribute('href', '/friends');
  });
});
