import React from 'react';
import { Linking } from 'react-native';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { ProfileView } from '@/components/profile/ProfileView';
import { AuthError, listeningService, userService } from '@/services';
import { mockUseAuth } from '../helpers/auth';
import { makeAlbum, makeProfile, makeSong, makeUser } from '../helpers/fixtures';
import { mockRouter } from '../helpers/mockRouter';
import { mockUsePlayer } from '../helpers/player';

jest.mock('@/providers/PlayerProvider');
jest.mock('@/providers/AuthProvider');
jest.mock('@/services', () => ({
  ...jest.requireActual('@/services'),
  userService: { getProfile: jest.fn(), setFollowing: jest.fn() },
  listeningService: { report: jest.fn(), getHistory: jest.fn() },
}));

const svc = userService as jest.Mocked<typeof userService>;
const listening = listeningService as jest.Mocked<typeof listeningService>;
const me = makeUser({ id: 'u1', displayName: 'Taha' });
const artist = makeUser({ id: 'a1', displayName: 'Nova Wave', role: 'musician' });

const listenerProfile = makeProfile({
  user: me,
  recentlyPlayed: [makeSong({ title: 'Recent Song' })],
  followedArtists: [artist],
});
const musicianProfile = makeProfile({
  user: artist,
  bio: 'Producer from Istanbul.',
  links: [{ label: 'Instagram', url: 'https://instagram.com' }],
  popularSongs: [makeSong({ title: 'Popular Song' })],
  albums: [makeAlbum({ title: 'Debut Album' })],
  studioSummary: { totalPlays: 2_540_000, last7Days: [100, 200, 300] },
});

let player: ReturnType<typeof mockUsePlayer>;
beforeEach(() => {
  player = mockUsePlayer();
  mockUseAuth({ user: me });
  // Your own "Recently played" comes from your listening history.
  listening.getHistory.mockResolvedValue({
    items: listenerProfile.recentlyPlayed.map((song) => ({
      id: 'h1',
      song,
      roomId: null,
      startedAt: '2026-11-28T10:00:00.000Z',
      durationListenedMs: song.durationMs,
      skipped: false,
    })),
    nextCursor: null,
  });
});

describe('ProfileView – own listener profile', () => {
  beforeEach(() => svc.getProfile.mockResolvedValue(listenerProfile));

  it('shows header, stats and listener sections', async () => {
    await render(<ProfileView userId="u1" />);
    expect(await screen.findByText('Taha')).toBeOnTheScreen();
    expect(screen.getByText('Listener')).toBeOnTheScreen();
    expect(screen.getByText('Followers')).toBeOnTheScreen();
    expect(screen.getByText('Following')).toBeOnTheScreen();
    expect(screen.queryByText('Listens')).toBeNull();
    expect(screen.getByText('Recently played')).toBeOnTheScreen();
    expect(screen.getByText('Recent Song')).toBeOnTheScreen();
    expect(screen.getByText('Following artists')).toBeOnTheScreen();
    expect(screen.getByText('Nova Wave')).toBeOnTheScreen();
  });

  it('shows owner controls but no studio card or follow button', async () => {
    await render(<ProfileView userId="u1" />);
    await screen.findByText('Taha');
    expect(screen.getByLabelText('Find people')).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Log out' })).toBeOnTheScreen();
    expect(screen.getByRole('button', { name: 'Delete account' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Follow' })).toBeNull();
    expect(screen.queryByText('Studio')).toBeNull();
  });

  it('opens the followers and following lists', async () => {
    await render(<ProfileView userId="u1" />);
    await screen.findByText('Taha');
    await fireEvent.press(screen.getByText('Followers'));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/connections',
      params: { userId: 'u1', kind: 'followers' },
    });
    await fireEvent.press(screen.getByText('Following'));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/connections',
      params: { userId: 'u1', kind: 'following' },
    });
  });

  it('opens user search from the magnifying glass', async () => {
    await render(<ProfileView userId="u1" />);
    await screen.findByText('Taha');
    await fireEvent.press(screen.getByLabelText('Find people'));
    expect(mockRouter.push).toHaveBeenCalledWith('/user-search');
  });

  it('opens settings from the gear', async () => {
    await render(<ProfileView userId="u1" />);
    await screen.findByText('Taha');
    await fireEvent.press(screen.getByRole('button', { name: 'Open settings' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/settings');
  });

  it('opens a followed artist’s profile', async () => {
    await render(<ProfileView userId="u1" />);
    await screen.findByText('Recently played');
    await fireEvent.press(screen.getByText('Nova Wave'));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/user/[id]', params: { id: 'a1' } });
  });

  it('logs out', async () => {
    const auth = mockUseAuth({ user: me });
    await render(<ProfileView userId="u1" />);
    await screen.findByText('Taha');
    await fireEvent.press(screen.getByRole('button', { name: 'Log out' }));
    expect(auth.logout).toHaveBeenCalled();
  });

  it('plays a recently played song with that list as the queue', async () => {
    svc.getProfile.mockResolvedValue(listenerProfile);
    await render(<ProfileView userId="u1" />);
    await fireEvent.press(await screen.findByText('Recent Song'));
    expect(player.play).toHaveBeenCalledWith(listenerProfile.recentlyPlayed[0], listenerProfile.recentlyPlayed);
  });

  it('plays a popular song with the popular songs as the queue', async () => {
    mockUseAuth({ user: artist });
    svc.getProfile.mockResolvedValue(musicianProfile);
    await render(<ProfileView userId="a1" />);
    await fireEvent.press(await screen.findByText('Popular Song'));
    expect(player.play).toHaveBeenCalledWith(musicianProfile.popularSongs[0], musicianProfile.popularSongs);
  });
});

describe('ProfileView – delete account', () => {
  beforeEach(() => svc.getProfile.mockResolvedValue(listenerProfile));

  const open = async (auth = mockUseAuth({ user: me })) => {
    await render(<ProfileView userId="u1" />);
    await screen.findByText('Taha');
    await fireEvent.press(screen.getByRole('button', { name: 'Delete account' }));
    return auth;
  };
  const confirm = () =>
    fireEvent.press(screen.getByRole('button', { name: 'Delete permanently' }));
  const typePassword = (value: string) =>
    fireEvent.changeText(screen.getByLabelText('Password'), value);

  it('asks for the password before deleting', async () => {
    const auth = await open();
    expect(screen.getByText('Delete account?')).toBeOnTheScreen();
    expect(screen.getByLabelText('Password')).toBeOnTheScreen();
    expect(auth.deleteAccount).not.toHaveBeenCalled();
  });

  it('does nothing without a password', async () => {
    const auth = await open();
    await confirm();
    expect(auth.deleteAccount).not.toHaveBeenCalled();
  });

  it('closes on cancel', async () => {
    const auth = await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByLabelText('Password')).not.toBeOnTheScreen();
    expect(auth.deleteAccount).not.toHaveBeenCalled();
  });

  it('deletes the account with the typed password', async () => {
    const auth = await open();
    await typePassword('password123');
    await confirm();
    expect(auth.deleteAccount).toHaveBeenCalledWith('password123');
  });

  it('says when the password is wrong', async () => {
    const deleteAccount = jest
      .fn()
      .mockRejectedValue(new AuthError('INVALID_CREDENTIALS', 'Incorrect password.'));
    await open(mockUseAuth({ user: me, deleteAccount }));
    await typePassword('nope');
    await confirm();
    expect(await screen.findByText('Incorrect password.')).toBeOnTheScreen();
  });

  it('shows an error when deleting fails', async () => {
    const deleteAccount = jest.fn().mockRejectedValue(new Error('x'));
    await open(mockUseAuth({ user: me, deleteAccount }));
    await typePassword('password123');
    await confirm();
    expect(
      await screen.findByText('Your account could not be deleted. Please try again.'),
    ).toBeOnTheScreen();
  });
});

describe('ProfileView – own musician profile', () => {
  beforeEach(() => {
    mockUseAuth({ user: artist });
    svc.getProfile.mockResolvedValue(musicianProfile);
    listening.getHistory.mockResolvedValue({ items: [], nextCursor: null });
  });

  it('shows studio card, catalogue, bio and links but no listener sections', async () => {
    await render(<ProfileView userId="a1" />);
    expect(await screen.findByText('Nova Wave')).toBeOnTheScreen();
    expect(screen.getByText('Musician')).toBeOnTheScreen();
    expect(screen.queryByText('Plays')).toBeNull();
    expect(screen.getByText('Studio')).toBeOnTheScreen();
    expect(screen.getByText('Popular songs')).toBeOnTheScreen();
    expect(screen.getByText('Popular Song')).toBeOnTheScreen();
    expect(screen.getByText('Albums')).toBeOnTheScreen();
    expect(screen.getByText('Debut Album')).toBeOnTheScreen();
    expect(screen.getByText('Producer from Istanbul.')).toBeOnTheScreen();
    expect(screen.getByText('Instagram')).toBeOnTheScreen();
    expect(screen.queryByText('Recently played')).toBeNull();
    expect(screen.queryByText('Following artists')).toBeNull();
  });

  it('opens the studio from the summary card', async () => {
    await render(<ProfileView userId="a1" />);
    await screen.findByText('Studio');
    await fireEvent.press(screen.getByText('Open ›'));
    expect(mockRouter.push).toHaveBeenCalledWith('/studio');
  });
});

describe('ProfileView – someone else’s profile', () => {
  beforeEach(() => {
    mockUseAuth({ user: me });
    svc.getProfile.mockResolvedValue({ ...musicianProfile, studioSummary: null });
    svc.setFollowing.mockResolvedValue(undefined);
  });

  it('shows a Follow button and hides owner controls', async () => {
    await render(<ProfileView userId="a1" />);
    expect(await screen.findByRole('button', { name: 'Follow' })).toBeOnTheScreen();
    expect(screen.queryByRole('button', { name: 'Log out' })).toBeNull();
    expect(screen.queryByRole('button', { name: 'Delete account' })).toBeNull();
    expect(screen.queryByLabelText('Find people')).toBeNull();
    expect(screen.queryByLabelText('Open settings')).toBeNull();
    expect(screen.queryByText('Studio')).toBeNull();
  });

  it('follows and updates the follower count immediately', async () => {
    await render(<ProfileView userId="a1" />);
    await fireEvent.press(await screen.findByRole('button', { name: 'Follow' }));
    expect(await screen.findByRole('button', { name: 'Following' })).toBeOnTheScreen();
    expect(screen.getByText('43')).toBeOnTheScreen();
    expect(svc.setFollowing).toHaveBeenCalledWith('a1', true);
  });
});

describe('ProfileView – links', () => {
  let openSpy: jest.SpyInstance;
  beforeEach(() => {
    openSpy = jest.spyOn(Linking, 'openURL').mockResolvedValue(undefined);
    svc.getProfile.mockResolvedValue({
      ...musicianProfile,
      studioSummary: null,
      links: [
        { label: 'Instagram', url: 'https://instagram.com' },
        { label: 'Script', url: 'javascript:alert(1)' },
        { label: 'Deep link', url: 'interlude://room/r1' },
      ],
    });
  });
  afterEach(() => openSpy.mockRestore());

  it('opens web links', async () => {
    await render(<ProfileView userId="a1" />);
    await fireEvent.press(await screen.findByText('Instagram'));
    expect(openSpy).toHaveBeenCalledWith('https://instagram.com');
  });

  it('does not offer links that are not web addresses', async () => {
    await render(<ProfileView userId="a1" />);
    await screen.findByText('Instagram');
    expect(screen.queryByText('Script')).toBeNull();
    expect(screen.queryByText('Deep link')).toBeNull();
  });
});

describe('ProfileView – errors', () => {
  it('shows an error with a retry button', async () => {
    svc.getProfile.mockRejectedValueOnce(new Error('x')).mockResolvedValueOnce(listenerProfile);
    await render(<ProfileView userId="u1" />);
    expect(await screen.findByText('Could not load this profile.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Taha')).toBeOnTheScreen();
  });
});
describe('ProfileView – public playlists', () => {
  it('lists them and opens one', async () => {
    svc.getProfile.mockResolvedValue({
      ...musicianProfile,
      playlists: [
        { id: '9', name: 'Mix', ownerId: 'a1', coverUrl: null, songIds: [], songCount: 4, createdAt: '' },
      ],
    });
    await render(<ProfileView userId="a1" />);
    await fireEvent.press(await screen.findByText('Mix'));
    expect(screen.getByText('4 songs')).toBeOnTheScreen();
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/playlist/[id]', params: { id: '9' } });
  });
});
