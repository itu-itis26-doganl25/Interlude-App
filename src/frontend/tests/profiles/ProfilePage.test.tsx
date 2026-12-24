import { render, screen, fireEvent, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as profileApi from '../../src/features/profiles/api';
import type { ListenerProfile, MusicianProfile } from '../../src/features/profiles/api';
import { ProfilePage } from '../../src/features/profiles/ProfilePage';
import * as followApi from '../../src/features/profiles/followApi';
import { SessionProvider } from '../../src/auth/SessionContext';
import { catalogueApi } from '../../src/features/catalogue/api';
import { libraryApi } from '../../src/features/library/api';
import type { Song } from '../../src/features/catalogue/api';
import { profileRoutes } from '../../src/features/profiles/routes';
import { CatalogueTestPlayer } from '../catalogue/CatalogueTestPlayer';

vi.mock('../../src/features/profiles/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/features/profiles/api')>()),
  getMyProfile: vi.fn(),
  getProfile: vi.fn(),
}));

vi.mock('../../src/features/profiles/followApi', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/features/profiles/followApi')>()),
  followUser: vi.fn(),
  unfollowUser: vi.fn(),
  getFollowing: vi.fn(),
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
  vi.restoreAllMocks();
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

describe('Shorter listener profile', () => {
  const songs = Array.from({ length: 8 }, (_, i) => ({ ...song, id: i + 1, title: `Song ${i + 1}` }));
  const artists = Array.from({ length: 7 }, (_, i) => ({
    ...band, id: 20 + i, username: `band${i}`, display_name: `Band ${i}`, is_following: true,
  }));

  function openWithSession(path: string) {
    return render(
      <SessionProvider initialValue={{ status: 'authenticated', role: 'listener', userId: '7' }}>
        <CatalogueTestPlayer>
          <MemoryRouter initialEntries={[path]}><Routes>{profileRoutes}</Routes></MemoryRouter>
        </CatalogueTestPlayer>
      </SessionProvider>,
    );
  }

  it('shows the last five played songs', async () => {
    api.getMyProfile.mockResolvedValue({ ...myProfile, recently_played: songs });
    openAt('/profile');

    const list = await screen.findByRole('list', { name: 'Recently played' });
    expect(within(list).getAllByRole('listitem')).toHaveLength(5);
    expect(within(list).getByRole('link', { name: 'Song 1' })).toBeInTheDocument();
  });

  it('leaves an empty "Recently played" out on someone else\'s profile only', async () => {
    api.getProfile.mockResolvedValue({ ...myProfile, is_me: false, recently_played: [] });
    const { unmount } = openAt('/users/7');
    await screen.findByRole('heading', { name: 'Sudi H' });
    expect(screen.queryByText('Recently played')).not.toBeInTheDocument();
    unmount();

    api.getMyProfile.mockResolvedValue({ ...myProfile, recently_played: [] });
    openAt('/profile');
    expect(await screen.findByText('Nothing played yet.')).toBeInTheDocument();
  });

  it('shows five followed artists and all of them in a pop-up with working buttons', async () => {
    api.getMyProfile.mockResolvedValue({ ...myProfile, following_count: 8, followed_artists: artists });
    vi.mocked(followApi.getFollowing).mockResolvedValue({
      count: 8, next: null, previous: null,
      results: [...artists, { ...sudi, id: 90, username: 'friend', display_name: 'Friend', is_following: true }],
    });
    vi.mocked(followApi.unfollowUser).mockResolvedValue({ is_following: false, follower_count: 3 });
    openWithSession('/profile');

    const section = within(await screen.findByRole('region', { name: 'Followed artists' }));
    expect(section.getAllByRole('listitem')).toHaveLength(5);
    fireEvent.click(section.getByRole('button', { name: 'More followed artists' }));

    const dialog = within(screen.getByRole('dialog', { name: 'Followed artists' }));
    expect(await dialog.findAllByRole('listitem')).toHaveLength(7); // musicians only
    fireEvent.click(dialog.getByRole('button', { name: 'Unfollow Band 0' }));
    expect(await dialog.findByRole('button', { name: 'Follow Band 0' })).toBeEnabled();
    expect(screen.getByRole('link', { name: '7 following' })).toBeInTheDocument();

    fireEvent.keyDown(document, { key: 'Escape' });
    expect(section.getByRole('button', { name: 'Follow Band 0' })).toBeInTheDocument();
  });

  it('has no "More" for five artists or fewer', async () => {
    api.getMyProfile.mockResolvedValue({ ...myProfile, followed_artists: artists.slice(0, 5) });
    openAt('/profile');
    await screen.findByRole('heading', { name: 'Followed artists' });
    expect(screen.queryByRole('button', { name: 'More followed artists' })).not.toBeInTheDocument();
  });
});

describe('Musician profile', () => {
  it('shows a heart on the popular songs, filled for the ones I like', async () => {
    api.getProfile.mockResolvedValue({
      ...bandProfile,
      popular_songs: [
        { ...song, play_count: 2, is_liked: true },
        { ...song, id: 9, title: 'Other', play_count: 1, is_liked: false },
      ],
    });
    openAt('/musicians/12');

    expect(await screen.findByRole('button', { name: 'Unlike Blue Hour' })).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('button', { name: 'Like Other' })).toHaveAttribute('aria-pressed', 'false');
  });

  describe('"All about" playlist', () => {
    const all = Array.from({ length: 130 }, (_, i) => ({
      ...song, id: i + 1, title: `Song ${i + 1}`, artist: { id: 12, username: 'band' }, album: null,
      album_title: null, genres: [], is_published: true, is_liked: false, like_count: 0,
      track_number: null, created_at: '2026-12-01T10:00:00Z',
    })) as Song[];

    function mockSongs(songs: Song[]) {
      return vi.spyOn(catalogueApi, 'songs').mockImplementation(async ({ page = 1, pageSize = 20 } = {}) => ({
        count: songs.length,
        next: page * pageSize < songs.length ? 'next' : null,
        previous: null,
        results: songs.slice((page - 1) * pageSize, page * pageSize),
      }));
    }

    function open(path: string) {
      return render(
        <CatalogueTestPlayer>
          <MemoryRouter initialEntries={[path]}><Routes>{profileRoutes}</Routes></MemoryRouter>
        </CatalogueTestPlayer>,
      );
    }

    it('is a card by "Interlude" with the avatar, and Play queues every song', async () => {
      const songs = mockSongs(all);
      api.getProfile.mockResolvedValue(bandProfile);
      open('/musicians/12');

      const card = within(await screen.findByRole('region', { name: 'All about The Band' }));
      expect(card.getByText('Interlude · 130 songs')).toBeInTheDocument();
      expect(card.queryByRole('link', { name: /Interlude/ })).not.toBeInTheDocument();
      expect(card.getByRole('link', { name: 'All about The Band' })).toHaveAttribute('href', '/musicians/12/songs');
      expect(screen.getByRole('region', { name: 'All about The Band' }).querySelector('img'))
        .toHaveAttribute('src', band.avatar_url);
      expect(songs).toHaveBeenCalledWith(expect.objectContaining({
        artist: 12, published: true, ordering: '-created_at',
      }));

      fireEvent.click(card.getByRole('button', { name: 'Play All about The Band' }));
      await waitFor(() => expect(screen.getByTestId('queue-ids').textContent?.split(',')).toHaveLength(130));
      expect(screen.getByTestId('current-track')).toHaveTextContent('1');
    });

    it('has a page that loads its songs in steps, can be saved, and has no edit or delete', async () => {
      mockSongs(all);
      vi.spyOn(libraryApi, 'artistPlaylistSaved').mockResolvedValue({ saved: false, can_save: true });
      const save = vi.spyOn(libraryApi, 'saveArtistPlaylist').mockResolvedValue({ saved: true });
      const unsave = vi.spyOn(libraryApi, 'unsaveArtistPlaylist').mockResolvedValue({ saved: false });
      api.getProfile.mockResolvedValue(bandProfile);
      open('/musicians/12/songs');

      const list = await screen.findByRole('list', { name: 'Songs' });
      expect(within(list).getAllByRole('listitem')).toHaveLength(20);
      expect(screen.getByText('Created by Interlude')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /edit|delete/i })).not.toBeInTheDocument();
      fireEvent.click(await screen.findByRole('button', { name: 'Save to my library' }));
      fireEvent.click(await screen.findByRole('button', { name: 'Saved to my library' }));
      expect(await screen.findByRole('button', { name: 'Save to my library' })).toBeEnabled();
      expect([save.mock.calls, unsave.mock.calls]).toEqual([[[12]], [[12]]]);
      fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
      await waitFor(() => expect(within(list).getAllByRole('listitem')).toHaveLength(40));

      fireEvent.click(screen.getByRole('button', { name: 'Add All about The Band to queue' }));
      await waitFor(() => expect(screen.getByTestId('queue-ids').textContent?.split(',')).toHaveLength(130));
    });

    it('is not shown without published songs', async () => {
      const songs = mockSongs([]);
      api.getProfile.mockResolvedValue(bandProfile);
      open('/musicians/12');
      await screen.findByRole('heading', { name: 'The Band' });
      await waitFor(() => expect(songs).toHaveBeenCalled());
      expect(screen.queryByText(/All about/)).not.toBeInTheDocument();
    });
  });
});
