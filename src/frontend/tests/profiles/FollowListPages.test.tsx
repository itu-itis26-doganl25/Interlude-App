// WBS-4.4: followers, following and friends lists (FR-45, FR-46).

import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '../../src/auth/SessionContext';
import { ApiError } from '../../src/lib/api/client';
import type { PersonCard } from '../../src/features/profiles/api';
import * as followApi from '../../src/features/profiles/followApi';
import { FollowListPage } from '../../src/features/profiles/FollowListPage';
import { FriendsPage } from '../../src/features/profiles/FriendsPage';

vi.mock('../../src/features/profiles/followApi');
const api = vi.mocked(followApi);

const me = { id: 7, username: 'sudi', display_name: 'Sudi H', avatar_url: null, role: 'listener' as const };
const band = { id: 12, username: 'band', display_name: 'The Band', avatar_url: null, role: 'musician' as const };
const deniz = { id: 21, username: 'deniz', display_name: '', avatar_url: null, role: 'listener' as const };

function pageOf<T extends PersonCard>(results: T[], next: string | null = null) {
  return { count: results.length, next, previous: null, results };
}

function openAt(path: string) {
  return render(
    <SessionProvider initialValue={{ status: 'authenticated', role: 'listener', userId: '7' }}>
      <MemoryRouter initialEntries={[path]}>
        <Routes>
          <Route path="/profile/followers" element={<FollowListPage kind="followers" />} />
          <Route path="/profile/following" element={<FollowListPage kind="following" />} />
          <Route path="/users/:userId/followers" element={<FollowListPage kind="followers" />} />
          <Route path="/users/:userId/following" element={<FollowListPage kind="following" />} />
          <Route path="/friends" element={<FriendsPage />} />
        </Routes>
      </MemoryRouter>
    </SessionProvider>,
  );
}

afterEach(() => {
  vi.resetAllMocks();
});

describe('Followers and following pages (FR-45, FR-46)', () => {
  it('lists my followers using my own id', async () => {
    api.getFollowers.mockResolvedValue(pageOf([{ ...band, is_following: false }, { ...deniz, is_following: true }]));
    openAt('/profile/followers');

    expect(await screen.findByRole('heading', { name: 'Followers', level: 1 })).toBeInTheDocument();
    expect(api.getFollowers).toHaveBeenCalledWith('7', 1);
    expect(screen.getByRole('link', { name: /@band/ })).toHaveAttribute('href', '/musicians/12');
    expect(screen.getByRole('link', { name: /@deniz/ })).toHaveAttribute('href', '/users/21');
    expect(screen.getByRole('link', { name: 'Back to profile' })).toHaveAttribute('href', '/profile');
  });

  it('lists someone else\'s followers using the id in the address', async () => {
    api.getFollowers.mockResolvedValue(pageOf([{ ...deniz, is_following: false }]));
    openAt('/users/12/followers');

    expect(await screen.findByRole('link', { name: /@deniz/ })).toBeInTheDocument();
    expect(api.getFollowers).toHaveBeenCalledWith('12', 1);
    expect(screen.getByRole('link', { name: 'Back to profile' })).toHaveAttribute('href', '/users/12');
  });

  it('lists the people someone follows', async () => {
    api.getFollowing.mockResolvedValue(pageOf([{ ...band, is_following: true }]));
    openAt('/users/21/following');

    expect(await screen.findByRole('heading', { name: 'Following', level: 1 })).toBeInTheDocument();
    expect(api.getFollowing).toHaveBeenCalledWith('21', 1);
    expect(screen.getByRole('button', { name: 'Unfollow The Band' })).toBeInTheDocument();
  });

  it('shows a follow button per row that matches what the viewer already does', async () => {
    api.getFollowers.mockResolvedValue(pageOf([{ ...band, is_following: false }, { ...deniz, is_following: true }]));
    openAt('/users/30/followers');

    expect(await screen.findByRole('button', { name: 'Follow The Band' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unfollow deniz' })).toBeInTheDocument();
  });

  it('has no follow button on the viewer\'s own row', async () => {
    api.getFollowers.mockResolvedValue(pageOf([{ ...me, is_following: false }, { ...band, is_following: false }]));
    openAt('/users/30/followers');

    await screen.findByRole('link', { name: /@sudi/ });
    expect(screen.queryByRole('button', { name: /Sudi H/ })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Follow The Band' })).toBeInTheDocument();
  });

  it('keeps a row after it is unfollowed so the user can undo it', async () => {
    api.getFollowing.mockResolvedValue(pageOf([{ ...band, is_following: true }]));
    api.unfollowUser.mockResolvedValue({ is_following: false, follower_count: 3 });
    openAt('/profile/following');

    fireEvent.click(await screen.findByRole('button', { name: 'Unfollow The Band' }));

    expect(api.unfollowUser).toHaveBeenCalledWith(12);
    expect(await screen.findByRole('button', { name: 'Follow The Band' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /@band/ })).toBeInTheDocument();
  });

  it('adds the next page when "Load more" is pressed, and hides the button at the end', async () => {
    api.getFollowers
      .mockResolvedValueOnce(pageOf([{ ...band, is_following: false }], 'http://test/api/profiles/30/followers/?page=2'))
      .mockResolvedValueOnce(pageOf([{ ...deniz, is_following: false }]));
    openAt('/users/30/followers');

    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));

    expect(await screen.findByRole('link', { name: /@deniz/ })).toBeInTheDocument();
    expect(api.getFollowers).toHaveBeenLastCalledWith('30', 2);
    expect(screen.getByRole('link', { name: /@band/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('has no "Load more" button when everything fits on one page', async () => {
    api.getFollowers.mockResolvedValue(pageOf([{ ...band, is_following: false }]));
    openAt('/users/30/followers');

    await screen.findByRole('link', { name: /@band/ });
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
  });

  it('shows a loading message first', () => {
    api.getFollowers.mockReturnValue(new Promise(() => {}));
    openAt('/users/30/followers');

    expect(screen.getByRole('status')).toHaveTextContent('Loading');
  });

  it('says when nobody follows yet', async () => {
    api.getFollowers.mockResolvedValue(pageOf([]));
    openAt('/profile/followers');

    expect(await screen.findByText('No followers yet.')).toBeInTheDocument();
  });

  it('says when the user follows nobody', async () => {
    api.getFollowing.mockResolvedValue(pageOf([]));
    openAt('/profile/following');

    expect(await screen.findByText('Not following anyone yet.')).toBeInTheDocument();
  });

  it('shows "Profile not found" when the account does not exist', async () => {
    api.getFollowers.mockRejectedValue(new ApiError(404, 'Not found.'));
    openAt('/users/999/followers');

    expect(await screen.findByRole('heading', { name: 'Profile not found' })).toBeInTheDocument();
  });

  it('shows an error and loads again when "Try again" is pressed', async () => {
    api.getFollowers.mockRejectedValueOnce(new Error('network down'));
    api.getFollowers.mockResolvedValueOnce(pageOf([{ ...band, is_following: false }]));
    openAt('/users/30/followers');

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('link', { name: /@band/ })).toBeInTheDocument();
  });
});

describe('Friends page', () => {
  it('lists the people the viewer and they follow each other', async () => {
    api.getFriends.mockResolvedValue(pageOf([
      { ...band, is_following: true, now_playing: null },
      { ...deniz, is_following: true, now_playing: null },
    ]));
    openAt('/friends');

    expect(await screen.findByRole('heading', { name: 'Friends', level: 1 })).toBeInTheDocument();
    expect(api.getFriends).toHaveBeenCalledWith(1);
    const list = screen.getByRole('list');
    expect(within(list).getByRole('link', { name: /@band/ })).toBeInTheDocument();
    expect(within(list).getByRole('link', { name: /@deniz/ })).toBeInTheDocument();
  });

  it('explains what friends are when there are none', async () => {
    api.getFriends.mockResolvedValue(pageOf([]));
    openAt('/friends');

    expect(await screen.findByText(/No friends yet\./)).toHaveTextContent('follow you back');
  });

  it('adds the next page when "Load more" is pressed', async () => {
    api.getFriends
      .mockResolvedValueOnce(pageOf([{ ...band, is_following: true, now_playing: null }], 'http://test/api/me/friends/?page=2'))
      .mockResolvedValueOnce(pageOf([{ ...deniz, is_following: true, now_playing: null }]));
    openAt('/friends');

    fireEvent.click(await screen.findByRole('button', { name: 'Load more' }));

    expect(await screen.findByRole('link', { name: /@deniz/ })).toBeInTheDocument();
    expect(api.getFriends).toHaveBeenLastCalledWith(2);
  });

  it('shows an error and loads again when "Try again" is pressed', async () => {
    api.getFriends.mockRejectedValueOnce(new Error('network down'));
    api.getFriends.mockResolvedValueOnce(pageOf([{ ...band, is_following: true, now_playing: null }]));
    openAt('/friends');

    expect(await screen.findByRole('alert')).toHaveTextContent('could not be loaded');
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findByRole('link', { name: /@band/ })).toBeInTheDocument();
  });
});
