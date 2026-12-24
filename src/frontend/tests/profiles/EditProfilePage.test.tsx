import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import * as profileApi from '../../src/features/profiles/api';
import type { ListenerProfile, MusicianProfile } from '../../src/features/profiles/api';
import { EditProfilePage } from '../../src/features/profiles/EditProfilePage';
import { ProfilePage } from '../../src/features/profiles/ProfilePage';
import { ApiError } from '../../src/lib/api/client';

vi.mock('../../src/features/profiles/api', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../src/features/profiles/api')>()),
  getMyProfile: vi.fn(),
  updateMyProfile: vi.fn(),
}));
vi.mock('../../src/features/playlists/PublicPlaylists', () => ({
  PublicPlaylists: () => 'Public playlists',
}));
const api = vi.mocked(profileApi);

const sudi = { id: 7, username: 'sudi', display_name: 'Sudi H', avatar_url: null, role: 'listener' as const };
const account = { ...sudi, email: 'sudi@example.com', created_at: '2026-11-01T00:00:00Z' };
const counts = { is_me: true, follower_count: 0, following_count: 0, is_following: false };

const listener: ListenerProfile = {
  ...counts, user: sudi, bio: 'Night owl.', links: [], recently_played: [], followed_artists: [],
};
const musician: MusicianProfile = {
  ...counts,
  user: { ...sudi, role: 'musician', avatar_url: 'https://cdn.example/me.png' },
  bio: '',
  links: [{ label: 'Bandcamp', url: 'https://band.bandcamp.com' }],
  popular_songs: [],
  albums: [],
};

function openEdit() {
  return render(
    <MemoryRouter initialEntries={['/profile/edit']}>
      <Routes>
        <Route path="/profile/edit" element={<EditProfilePage />} />
        <Route path="/profile" element={<ProfilePage />} />
      </Routes>
    </MemoryRouter>,
  );
}

function save() {
  fireEvent.click(screen.getByRole('button', { name: 'Save changes' }));
}

beforeEach(() => {
  // jsdom has no object URLs; the picture preview needs them.
  URL.createObjectURL = vi.fn(() => 'blob:preview');
  URL.revokeObjectURL = vi.fn();
});

afterEach(() => {
  vi.resetAllMocks();
});

describe('EditProfilePage (FR-12, UC-05)', () => {
  it('fills the form with the current profile', async () => {
    api.getMyProfile.mockResolvedValue(listener);
    openEdit();

    expect(await screen.findByLabelText('Display name')).toHaveValue('Sudi H');
    expect(screen.getByLabelText('Bio')).toHaveValue('Night owl.');
    expect(screen.queryByRole('group', { name: 'Links' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Cancel' })).toHaveAttribute('href', '/profile');
  });

  it('saves the changes and shows the profile with a confirmation', async () => {
    api.getMyProfile.mockResolvedValue(listener);
    api.updateMyProfile.mockResolvedValue(account);
    openEdit();

    fireEvent.change(await screen.findByLabelText('Display name'), { target: { value: 'Sudenaz' } });
    save();

    expect(await screen.findByText('Your profile was saved.')).toBeInTheDocument();
    expect(api.updateMyProfile).toHaveBeenCalledWith({ display_name: 'Sudenaz', bio: 'Night owl.' });
  });

  it('lets a musician add a link', async () => {
    api.getMyProfile.mockResolvedValue(musician);
    api.updateMyProfile.mockResolvedValue(account);
    openEdit();

    fireEvent.click(await screen.findByRole('button', { name: 'Add a link' }));
    fireEvent.change(screen.getByLabelText('Link 2 label'), { target: { value: 'Website' } });
    fireEvent.change(screen.getByLabelText('Link 2 address'), { target: { value: 'https://band.example' } });
    save();

    await screen.findByText('Your profile was saved.');
    expect(api.updateMyProfile).toHaveBeenCalledWith(expect.objectContaining({
      links: [
        { label: 'Bandcamp', url: 'https://band.bandcamp.com' },
        { label: 'Website', url: 'https://band.example' },
      ],
    }));
  });

  it('checks the form before saving', async () => {
    api.getMyProfile.mockResolvedValue(listener);
    openEdit();

    fireEvent.change(await screen.findByLabelText('Display name'), { target: { value: 'S' } });
    save();

    expect(screen.getByText('Use 2–40 characters.')).toBeInTheDocument();
    expect(api.updateMyProfile).not.toHaveBeenCalled();
  });

  it('shows a server error under the picture field', async () => {
    api.getMyProfile.mockResolvedValue(listener);
    api.updateMyProfile.mockRejectedValue(
      new ApiError(400, 'avatar: too large', {
        error: {
          code: 'validation_error',
          message: 'avatar: too large',
          fields: { avatar: ['The image is too large (max 5 MB).'] },
        },
      }),
    );
    openEdit();
    const file = new File(['png'], 'me.png', { type: 'image/png' });

    fireEvent.change(await screen.findByLabelText('Choose a picture'), { target: { files: [file] } });
    save();

    expect(await screen.findByText('The image is too large (max 5 MB).')).toBeInTheDocument();
    expect(api.updateMyProfile).toHaveBeenCalledWith(expect.objectContaining({ avatar: file }));
  });

  it('removes the current picture', async () => {
    api.getMyProfile.mockResolvedValue(musician);
    api.updateMyProfile.mockResolvedValue(account);
    openEdit();

    fireEvent.click(await screen.findByRole('button', { name: 'Remove picture' }));
    save();

    await screen.findByText('Your profile was saved.');
    expect(api.updateMyProfile).toHaveBeenCalledWith(expect.objectContaining({ remove_avatar: true }));
  });

  it('offers to try again when the profile cannot be loaded', async () => {
    api.getMyProfile.mockRejectedValueOnce(new Error('network down')).mockResolvedValueOnce(listener);
    openEdit();

    fireEvent.click(await screen.findByRole('button', { name: 'Try again' }));

    expect(await screen.findByLabelText('Display name')).toHaveValue('Sudi H');
  });
});