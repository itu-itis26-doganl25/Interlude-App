import { cleanup, fireEvent, render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RoomParticipantAvatar } from '../../src/features/rooms/RoomParticipantAvatar';
import { getProfile } from '../../src/features/profiles/api';
import type { Profile } from '../../src/features/profiles/api';

vi.mock('../../src/features/profiles/api', () => ({ getProfile: vi.fn() }));

const user = { id: 9, username: 'mert', display_name: 'Mert' };
const freshUrl = 'https://cdn.test/fresh.png';
const profile = { user: { ...user, role: 'listener', avatar_url: freshUrl } } as Profile;

beforeEach(() => { vi.mocked(getProfile).mockReset().mockResolvedValue(profile); });
afterEach(cleanup);

describe('Room participant avatar recovery', () => {
  it('recovers a picture from the profile endpoint when the room omits the avatar', async () => {
    const { container } = render(<RoomParticipantAvatar user={user} />);
    await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', freshUrl));
    expect(getProfile).toHaveBeenCalledExactlyOnceWith(user.id);
  });

  it('refreshes a broken signed URL, but does not retry indefinitely', async () => {
    const { container } = render(
      <RoomParticipantAvatar user={{ ...user, avatar_url: 'https://cdn.test/expired.png' }} />,
    );
    fireEvent.error(container.querySelector('img')!);
    await waitFor(() => expect(container.querySelector('img')).toHaveAttribute('src', freshUrl));
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(getProfile).toHaveBeenCalledTimes(1);
  });

  it('shows initials for explicit null without asking the profile endpoint', () => {
    const { container } = render(<RoomParticipantAvatar user={{ ...user, avatar_url: null }} />);
    expect(container.querySelector('.avatar-initials')).toHaveTextContent('M');
    expect(getProfile).not.toHaveBeenCalled();
  });
});
