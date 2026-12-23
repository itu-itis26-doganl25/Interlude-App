import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { SessionProvider } from '../../src/auth/SessionContext';
import { SidebarAccount } from '../../src/components/SidebarAccount';
import { getMyProfile, notifyMyProfileChanged } from '../../src/features/profiles/api';
import type { Profile } from '../../src/features/profiles/api';

vi.unmock('../../src/components/SidebarAvatar');
vi.mock('../../src/features/profiles/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/features/profiles/api')>()),
  getMyProfile: vi.fn(),
}));

function profileWith(avatar_url: string | null): Profile {
  return {
    user: { id: 1, username: 'kaaaaagan', display_name: 'Kağan', avatar_url, role: 'listener' },
    bio: '', links: [], is_me: true, follower_count: 0, following_count: 0, is_following: false,
    recently_played: [],
  } as unknown as Profile;
}

function renderCard() {
  return render(
    <SessionProvider initialValue={{ status: 'authenticated', role: 'listener', userId: '1', username: 'kaaaaagan' }}>
      <MemoryRouter><SidebarAccount /></MemoryRouter>
    </SessionProvider>,
  );
}

describe('SidebarAccount', () => {
  beforeEach(() => vi.mocked(getMyProfile).mockReset());

  it('shows the profile picture of the signed-in user', async () => {
    vi.mocked(getMyProfile).mockResolvedValue(profileWith('https://cdn.example.test/me.png'));
    const { container } = renderCard();
    await waitFor(() => expect(container.querySelector('.sidebar-account img')).toHaveAttribute('src', 'https://cdn.example.test/me.png'));
    expect(screen.getByText('kaaaaagan')).toBeInTheDocument();
  });

  it('keeps the initial when there is no picture', async () => {
    vi.mocked(getMyProfile).mockResolvedValue(profileWith(null));
    const { container } = renderCard();
    await waitFor(() => expect(getMyProfile).toHaveBeenCalled());
    expect(container.querySelector('.sidebar-account img')).toBeNull();
    expect(screen.getByText('K')).toBeInTheDocument();
  });

  it('falls back to the initial when the picture fails to load', async () => {
    vi.mocked(getMyProfile).mockResolvedValue(profileWith('https://cdn.example.test/gone.png'));
    const { container } = renderCard();
    const img = await waitFor(() => {
      const found = container.querySelector('.sidebar-account img');
      expect(found).not.toBeNull();
      return found as HTMLImageElement;
    });
    fireEvent.error(img);
    expect(container.querySelector('.sidebar-account img')).toBeNull();
    expect(screen.getByText('K')).toBeInTheDocument();
  });

  it('picks up a new picture after the profile is saved', async () => {
    vi.mocked(getMyProfile).mockResolvedValueOnce(profileWith(null));
    const { container } = renderCard();
    await waitFor(() => expect(getMyProfile).toHaveBeenCalledTimes(1));
    vi.mocked(getMyProfile).mockResolvedValueOnce(profileWith('https://cdn.example.test/new.png'));
    notifyMyProfileChanged();
    await waitFor(() => expect(container.querySelector('.sidebar-account img')).toHaveAttribute('src', 'https://cdn.example.test/new.png'));
  });
});
