import { render, screen, fireEvent, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as profileApi from '../../src/features/profiles/api';
import type { ListenerProfile, MusicianProfile } from '../../src/features/profiles/api';
import { ProfilePage } from '../../src/features/profiles/ProfilePage';
import { CatalogueTestPlayer } from '../catalogue/CatalogueTestPlayer';

vi.mock('../../src/features/profiles/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/features/profiles/api')>()),
  getMyProfile: vi.fn(),
  getProfile: vi.fn(),
}));

vi.mock('../../src/features/playlists/PublicPlaylists', () => ({
  PublicPlaylists: ({ userId }: { userId: number }) => `Public playlists of ${userId}`,
}));
const api = vi.mocked(profileApi);

const sudi = { id: 7, username: 'sudi', display_name: 'Sudi H', avatar_url: null, role: 'listener' as const };
const band = { id: 12, username: 'band', display_name: 'The Band', avatar_url: 'https://cdn.example/band.png', role: 'musician' as const };
const song = { id: 3, title: 'Blue Hour', artist: band, album: { id: 4, title: 'Nights' }, cover: null, duration_seconds: 185 };

const myProfile: ListenerProfile = {
  user: sudi, bio: 'Night owl.', links: [], is_me: true,
  follower_count: 1, following_count: 2, is_following: false,
  recently_played: [song],
  followed_artists: [{ ...band, is_following: true }],
};

const bandProfile: MusicianProfile = {
  user: band, bio: '', links: [{ label: 'Bandcamp', url: 'https://band.bandcamp.com' }], is_me: false,
  follower_count: 40, following_count: 0, is_following: false,
  popular_songs: [{ ...song, play_count: 120 }],
  albums: [{ id: 4, title: 'Nights', cover: null, release_date: '2025-05-01' }],
};

function openAt(path: string) {
  return render(
    <CatalogueTestPlayer>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/users/:userId" element={<ProfilePage />} />
          <Route path="/musicians/:musicianId" element={<ProfilePage />} />
        </Routes>
      </MemoryRouter>
    </CatalogueTestPlayer>,
  );
}

afterEach(() => {
  vi.resetAllMocks();
});

describe('ProfilePage (FR-12, FR-13)', () => {
  it('shows my own profile with an edit button', async () => {
    api.getMyProfile.mockResolvedValue(myProfile);
    openAt('/profile');

    expect(await screen.findByRole('heading', { name: 'Sudi H', level: 1 })).toBeInTheDocument();
    expect(screen.getByText('@sudi')).toBeInTheDocument();
    expect(screen.getByText('Night owl.')).toBeInTheDocument();
    expect(screen.getByText('SH')).toBeInTheDocument(); // initials, no picture
    expect(screen.getByRole('link', { name: 'Edit profile' })).toHaveAttribute('href', '/profile/edit');
    expect(screen.queryByRole('link', { name: /report/i })).not.toBeInTheDocument();
  });

  it('shows a listener\'s recently played songs and followed artists', async () => {
    api.getMyProfile.mockResolvedValue(myProfile);
    openAt('/profile');

    expect(await screen.findByRole('link', { name: 'Blue Hour' })).toHaveAttribute('href', '/tracks/3');
    expect(screen.getByText('3:05')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /@band/ })).toHaveAttribute('href', '/musicians/12');
    expect(screen.getByText('Public playlists of 7')).toBeInTheDocument();
  });

  it('shows a musician\'s songs, albums, links and report link', async () => {
    api.getProfile.mockResolvedValue(bandProfile);
    const { container } = openAt('/musicians/12');

    expect(await screen.findByRole('heading', { name: 'The Band', level: 1 })).toBeInTheDocument();
    expect(api.getProfile).toHaveBeenCalledWith('12');
    expect(screen.getByRole('button', { name: 'Play Blue Hour' })).toBeInTheDocument();
    const albums = within(screen.getByRole('region', { name: 'Albums' }));
    expect(albums.getByRole('link', { name: 'Nights' })).toHaveAttribute('href', '/albums/4');
    expect(albums.getByText('2025')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Bandcamp' })).toHaveAttribute('rel', 'noopener noreferrer');
    expect(screen.getByRole('link', { name: /report/i })).toHaveAttribute('href', '/musicians/12/report');
    expect(screen.queryByRole('link', { name: 'Edit profile' })).not.toBeInTheDocument();
    expect(container.querySelector('img.avatar')).toHaveAttribute('src', 'https://cdn.example/band.png');
  });

  it('says when a musician has no releases yet', async () => {
    api.getProfile.mockResolvedValue({ ...bandProfile, popular_songs: [], albums: [] });
    openAt('/musicians/12');

    expect(await screen.findByText('No releases yet.')).toBeInTheDocument();
  });

  it('shows "Profile not found" for a missing or deactivated account', async () => {
    api.getProfile.mockResolvedValue(null);
    openAt('/users/999');

    expect(await screen.findByRole('heading', { name: 'Profile not found' })).toBeInTheDocument();
  });

  it('shows an error when the profile cannot be loaded', async () => {
    api.getProfile.mockRejectedValue(new Error('network down'));
    openAt('/users/5');

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
  });

  it('offers to try again when the profile cannot be loaded', async () => {
    api.getProfile.mockRejectedValueOnce(new Error('network down')).mockResolvedValueOnce(bandProfile);
    openAt('/musicians/12');

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('heading', { name: 'The Band', level: 1 })).toBeInTheDocument();
  });
});