import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import FriendsScreen from '@/app/friends';
import { userService } from '@/services';
import { makeFriend, makeSong, makeUser } from '../helpers/fixtures';
import { mockRouter } from '../helpers/mockRouter';
import { mockUsePlayer } from '../helpers/player';

jest.mock('@/providers/PlayerProvider');
jest.mock('@/services', () => ({
  ...jest.requireActual('@/services'),
  userService: { getFriends: jest.fn() },
}));

const svc = userService as jest.Mocked<typeof userService>;

const soloSong = makeSong({ id: 's3', title: 'Bosphorus Nights', artistName: 'Kaya Dere' });
const roomSong = makeSong({ id: 's2', title: 'Glass Horizon', artistName: 'Lumen' });
const privateSong = makeSong({ id: 's4', title: 'Afterglow', artistName: 'Nova Wave' });

const solo = makeFriend({
  user: makeUser({ id: 'u7', displayName: 'caner' }),
  nowPlaying: { song: soloSong, room: null },
});
const inPublicRoom = makeFriend({
  user: makeUser({ id: 'a1', displayName: 'Nova Wave', role: 'musician' }),
  nowPlaying: { song: roomSong, room: { visibility: 'public', id: 'r2', name: 'Indie Friday' } },
});
const inPrivateRoom = makeFriend({
  user: makeUser({ id: 'u9', displayName: 'melis' }),
  nowPlaying: { song: privateSong, room: { visibility: 'private' } },
});
const idle = makeFriend({ user: makeUser({ id: 'u11', displayName: 'deniz' }) });
const idleArtist = makeFriend({
  user: makeUser({ id: 'a2', displayName: 'Lumen', role: 'musician' }),
});

let player: ReturnType<typeof mockUsePlayer>;

beforeEach(() => {
  player = mockUsePlayer();
  svc.getFriends.mockResolvedValue([solo, inPublicRoom, inPrivateRoom, idle, idleArtist]);
});

const open = async () => {
  await render(<FriendsScreen />);
  await screen.findByText('caner');
};

describe('Friends screen: rows', () => {
  it('shows what each friend is playing', async () => {
    await open();
    expect(screen.getByText('♪ Bosphorus Nights — Kaya Dere')).toBeOnTheScreen();
    expect(screen.getByText('♪ Glass Horizon — Lumen')).toBeOnTheScreen();
    expect(screen.getByText('♪ Afterglow — Nova Wave · In a private room')).toBeOnTheScreen();
  });

  it('shows only the role for friends without activity', async () => {
    await open();
    expect(screen.getAllByText('Listener')).toHaveLength(1);
    expect(screen.getAllByText('Artist')).toHaveLength(1);
    expect(screen.queryByText(/not listening/i)).toBeNull();
  });

  it('offers play for songs and join only for public rooms', async () => {
    await open();
    expect(screen.getAllByRole('button', { name: /^Play / })).toHaveLength(3);
    expect(screen.getAllByRole('button', { name: /^Join room / })).toHaveLength(1);
  });

  it("opens the friend's profile", async () => {
    await open();
    await fireEvent.press(screen.getByRole('button', { name: "Open caner's profile" }));
    expect(mockRouter.push).toHaveBeenCalledWith({
      pathname: '/user/[id]',
      params: { id: 'u7' },
    });
    expect(player.play).not.toHaveBeenCalled();
  });

  it('joins a public room', async () => {
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Join room Indie Friday' }));
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/room/[id]', params: { id: 'r2' } });
  });

  it('plays the song on its own and stays on the screen', async () => {
    await open();
    await fireEvent.press(screen.getByRole('button', { name: 'Play Afterglow' }));
    expect(player.play.mock.calls).toEqual([[privateSong]]);
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('shows the mini player while something is loaded', async () => {
    mockUsePlayer({ currentSong: makeSong({ title: 'Loaded Song' }) });
    await open();
    expect(screen.getByText('Loaded Song')).toBeOnTheScreen();
  });
});

describe('Friends screen: states', () => {
  it('explains what friends are when there are none', async () => {
    svc.getFriends.mockResolvedValue([]);
    await render(<FriendsScreen />);
    expect(
      await screen.findByText('No friends yet. Friends are people you follow who follow you back.'),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Find people' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/user-search');
  });

  it('shows an error and recovers on retry', async () => {
    svc.getFriends.mockRejectedValueOnce(new Error('x'));
    await render(<FriendsScreen />);
    expect(
      await screen.findByText('Could not load your friends. Please try again.'),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('caner')).toBeOnTheScreen();
  });
});
