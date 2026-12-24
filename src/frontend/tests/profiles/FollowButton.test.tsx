// WBS-4.4: the follow / unfollow button with an optimistic update (FR-45, FR-46).

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import * as followApi from '../../src/features/profiles/followApi';
import { FollowButton } from '../../src/features/profiles/FollowButton';

vi.mock('../../src/features/profiles/followApi');
const api = vi.mocked(followApi);

/** A promise the test settles by hand, to look at the screen while a request is in flight. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

afterEach(() => {
  vi.resetAllMocks();
});

describe('FollowButton (FR-45, FR-46)', () => {
  it('offers to follow someone the viewer does not follow', () => {
    render(<FollowButton userId={12} name="The Band" following={false} />);

    const button = screen.getByRole('button', { name: 'Follow The Band' });
    expect(button).toHaveTextContent('Follow');
    expect(button).toBeEnabled();
  });

  it('offers to unfollow someone the viewer already follows', () => {
    render(<FollowButton userId={12} name="The Band" following />);

    expect(screen.getByRole('button', { name: 'Unfollow The Band' })).toHaveTextContent('Following');
  });

  it('switches at once and is locked while the request is running', async () => {
    const request = deferred<followApi.FollowState>();
    api.followUser.mockReturnValue(request.promise);
    render(<FollowButton userId={12} name="The Band" following={false} />);

    fireEvent.click(screen.getByRole('button', { name: 'Follow The Band' }));

    const button = screen.getByRole('button', { name: 'Unfollow The Band' });
    expect(button).toBeDisabled();
    expect(api.followUser).toHaveBeenCalledWith(12);

    request.resolve({ is_following: true, follower_count: 41 });
    await waitFor(() => expect(button).toBeEnabled());
    expect(button).toHaveTextContent('Following');
  });

  it('sends only one request when clicked twice quickly', () => {
    api.followUser.mockReturnValue(new Promise(() => {}));
    render(<FollowButton userId={12} name="The Band" following={false} />);

    const button = screen.getByRole('button', { name: 'Follow The Band' });
    fireEvent.click(button);
    fireEvent.click(button);

    expect(api.followUser).toHaveBeenCalledTimes(1);
  });

  it('unfollows with the delete call', async () => {
    api.unfollowUser.mockResolvedValue({ is_following: false, follower_count: 39 });
    render(<FollowButton userId={12} name="The Band" following />);

    fireEvent.click(screen.getByRole('button', { name: 'Unfollow The Band' }));

    expect(api.unfollowUser).toHaveBeenCalledWith(12);
    expect(await screen.findByRole('button', { name: 'Follow The Band' })).toBeEnabled();
  });

  it('reports the change at once and the server\'s follower count when it arrives', async () => {
    const request = deferred<followApi.FollowState>();
    api.followUser.mockReturnValue(request.promise);
    const onChange = vi.fn();
    render(<FollowButton userId={12} name="The Band" following={false} onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Follow The Band' }));
    expect(onChange).toHaveBeenLastCalledWith(true, undefined);

    request.resolve({ is_following: true, follower_count: 41 });
    await waitFor(() => expect(onChange).toHaveBeenLastCalledWith(true, 41));
  });

  it('goes back and tells the user when the request fails', async () => {
    api.followUser.mockRejectedValue(new Error('network down'));
    const onChange = vi.fn();
    render(<FollowButton userId={12} name="The Band" following={false} onChange={onChange} />);

    fireEvent.click(screen.getByRole('button', { name: 'Follow The Band' }));

    expect(await screen.findByRole('alert')).toHaveTextContent("Couldn't update follow. Try again.");
    expect(screen.getByRole('button', { name: 'Follow The Band' })).toBeEnabled();
    expect(onChange).toHaveBeenLastCalledWith(false, undefined);
  });

  it('clears the error message on the next attempt', async () => {
    api.followUser.mockRejectedValueOnce(new Error('network down'));
    api.followUser.mockResolvedValueOnce({ is_following: true, follower_count: 1 });
    render(<FollowButton userId={12} name="The Band" following={false} />);

    fireEvent.click(screen.getByRole('button', { name: 'Follow The Band' }));
    await screen.findByRole('alert');

    fireEvent.click(screen.getByRole('button', { name: 'Follow The Band' }));
    await waitFor(() => expect(screen.queryByRole('alert')).not.toBeInTheDocument());
    expect(await screen.findByRole('button', { name: 'Unfollow The Band' })).toBeEnabled();
  });
});
