import React from 'react';
import { Alert, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { usePreventRemove } from 'expo-router';
import EditProfileScreen from '@/app/edit-profile';
import { imagePickerService, userService, type UserProfile } from '@/services';
import type { User } from '@/types/models';
import { mockUseAuth } from '../helpers/auth';
import { deferred } from '../helpers/deferred';
import { makeProfile, makeUser } from '../helpers/fixtures';
import { mockRouter } from '../helpers/mockRouter';

jest.mock('expo-router', () => {
  const { mockRouter } = require('../helpers/mockRouter');
  return { useRouter: () => mockRouter, usePreventRemove: jest.fn() };
});
jest.mock('@/providers/AuthProvider');
jest.mock('@/services', () => ({
  ...jest.requireActual('@/services'),
  userService: { getProfile: jest.fn(), updateMyProfile: jest.fn() },
  imagePickerService: { pickAvatar: jest.fn() },
}));

const svc = userService as jest.Mocked<typeof userService>;
const picker = imagePickerService as jest.Mocked<typeof imagePickerService>;
const prevent = usePreventRemove as jest.Mock;

const LOAD_ERROR = 'Could not load your profile. Please try again.';
const SAVE_ERROR = 'Could not save your profile. Please try again.';
const PICK_ERROR = 'Could not open your photos. Please try again.';
const SIZE_ERROR = 'Choose an image smaller than 5 MB.';

const photo = { uri: 'file:///new.jpg', mimeType: 'image/jpeg', fileSize: 1000 };
const listener = makeUser({ id: 'u1', displayName: 'Taha' });
const musician = makeUser({ id: 'u1', displayName: 'Nova', role: 'musician' });
const instagram = { label: 'Instagram', url: 'https://instagram.com/nova' };

let auth: ReturnType<typeof mockUseAuth>;
let alertSpy: jest.SpyInstance;

beforeEach(() => {
  svc.getProfile.mockReset();
  svc.updateMyProfile.mockReset().mockImplementation(async (update) => ({
    ...listener,
    displayName: update.displayName,
  }));
  picker.pickAvatar.mockReset().mockResolvedValue(photo);
  prevent.mockReset();
  mockRouter.back.mockReset();
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});
afterEach(() => alertSpy.mockRestore());

const field = (label: string) => screen.getByLabelText(label);
const button = (name: string) => screen.getByRole('button', { name });
const queryButton = (name: string) => screen.queryByRole('button', { name });
const type = (label: string, text: string) => fireEvent.changeText(field(label), text);
const press = (name: string) => fireEvent.press(button(name));
/** The leave guard as the screen last set it up. */
const guard = () => {
  const [active, onPrevented] = prevent.mock.calls[prevent.mock.calls.length - 1];
  return {
    active: active as boolean,
    onPrevented: onPrevented as (options: { repeat: () => void }) => void,
  };
};

async function open(user: User = listener, overrides: Partial<UserProfile> = {}) {
  auth = mockUseAuth({ user });
  svc.getProfile.mockResolvedValue(makeProfile({ user, ...overrides }));
  await render(<EditProfileScreen />);
  await screen.findByLabelText('Display name');
}

describe('EditProfileScreen: loading', () => {
  it('fills the form with the current profile', async () => {
    await open(listener, { bio: 'Hello there.' });
    expect(svc.getProfile).toHaveBeenCalledWith('u1');
    expect(field('Display name')).toHaveDisplayValue('Taha');
    expect(field('Bio')).toHaveDisplayValue('Hello there.');
  });

  it('shows an error and retries', async () => {
    mockUseAuth({ user: listener });
    svc.getProfile
      .mockRejectedValueOnce(new Error('x'))
      .mockResolvedValue(makeProfile({ user: listener }));
    await render(<EditProfileScreen />);
    expect(await screen.findByText(LOAD_ERROR)).toBeOnTheScreen();
    await press('Try again');
    expect(await screen.findByLabelText('Display name')).toHaveDisplayValue('Taha');
  });

  it('has no link fields for listeners', async () => {
    await open();
    expect(queryButton('Add link')).toBeNull();
    expect(screen.queryByText('Links')).toBeNull();
  });

  it('shows a musician’s links', async () => {
    await open(musician, { links: [instagram] });
    expect(screen.getByText('Links')).toBeOnTheScreen();
    expect(field('Link 1 name')).toHaveDisplayValue('Instagram');
    expect(field('Link 1 address')).toHaveDisplayValue('https://instagram.com/nova');
    expect(button('Add link')).toBeOnTheScreen();
  });
});

describe('EditProfileScreen: saving', () => {
  it('allows saving only while something is different', async () => {
    await open();
    expect(button('Save')).toBeDisabled();
    await type('Display name', 'Taha A');
    expect(button('Save')).toBeEnabled();
    await type('Display name', 'Taha');
    expect(button('Save')).toBeDisabled();
  });

  it('saves the cleaned values, updates the user and goes back', async () => {
    const saved = { ...listener, displayName: 'Taha A' };
    svc.updateMyProfile.mockResolvedValue(saved);
    await open();
    await type('Display name', '  Taha A  ');
    await type('Bio', 'Night listener.');
    await press('Save');
    expect(svc.updateMyProfile).toHaveBeenCalledWith({
      displayName: 'Taha A',
      bio: 'Night listener.',
      links: [],
    });
    // The photo was not touched, so it is not sent at all.
    expect(svc.updateMyProfile.mock.calls[0][0]).not.toHaveProperty('avatar');
    expect(auth.updateUser).toHaveBeenCalledWith(saved);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('shows what is wrong without saving', async () => {
    await open();
    await type('Display name', 'T');
    await type('Bio', 'a'.repeat(161));
    await press('Save');
    expect(screen.getByText('Display name must be 2–40 characters.')).toBeOnTheScreen();
    expect(screen.getByText('Bio can be at most 160 characters.')).toBeOnTheScreen();
    expect(svc.updateMyProfile).not.toHaveBeenCalled();
  });

  it('stays and keeps what was typed when saving fails', async () => {
    svc.updateMyProfile.mockRejectedValue(new Error('x'));
    await open();
    await type('Display name', 'Taha A');
    await press('Save');
    expect(await screen.findByText(SAVE_ERROR)).toBeOnTheScreen();
    expect(field('Display name')).toHaveDisplayValue('Taha A');
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(button('Save')).toBeEnabled();
  });

  it('does not save twice while saving', async () => {
    const request = deferred<User>();
    svc.updateMyProfile.mockReturnValue(request.promise);
    await open();
    await type('Display name', 'Taha A');
    const save = button('Save');
    await fireEvent.press(save);
    await fireEvent.press(save);
    expect(svc.updateMyProfile).toHaveBeenCalledTimes(1);
    await act(async () => request.resolve(listener));
  });
});

describe('EditProfileScreen: photo', () => {
  it('sends a newly chosen photo', async () => {
    await open();
    await press('Change photo');
    await press('Save');
    expect(svc.updateMyProfile).toHaveBeenCalledWith(
      expect.objectContaining({ avatar: { uri: 'file:///new.jpg', mimeType: 'image/jpeg' } }),
    );
  });

  it('changes nothing when the picker is cancelled', async () => {
    picker.pickAvatar.mockResolvedValue(null);
    await open();
    await press('Change photo');
    expect(button('Save')).toBeDisabled();
  });

  it('refuses an image over 5 MB', async () => {
    picker.pickAvatar.mockResolvedValue({ ...photo, fileSize: 5 * 1024 * 1024 + 1 });
    await open();
    await press('Change photo');
    expect(await screen.findByText(SIZE_ERROR)).toBeOnTheScreen();
    expect(button('Save')).toBeDisabled();
  });

  it('accepts an image whose size is unknown', async () => {
    picker.pickAvatar.mockResolvedValue({ ...photo, fileSize: null });
    await open();
    await press('Change photo');
    expect(button('Save')).toBeEnabled();
  });

  it('says so when the photos cannot be opened', async () => {
    picker.pickAvatar.mockRejectedValue(new Error('x'));
    await open();
    await press('Change photo');
    expect(await screen.findByText(PICK_ERROR)).toBeOnTheScreen();
  });

  it('removes the current photo', async () => {
    await open({ ...listener, avatarUrl: 'https://cdn.example/me.jpg' });
    await press('Remove photo');
    expect(queryButton('Remove photo')).toBeNull();
    await press('Save');
    expect(svc.updateMyProfile).toHaveBeenCalledWith(expect.objectContaining({ avatar: null }));
  });

  it('treats removing a just chosen first photo as no change', async () => {
    await open();
    expect(queryButton('Remove photo')).toBeNull();
    await press('Change photo');
    await press('Remove photo');
    expect(button('Save')).toBeDisabled();
  });
});

describe('EditProfileScreen: links', () => {
  it('adds, edits and removes links', async () => {
    await open(musician, { links: [instagram] });
    await press('Add link');
    await type('Link 2 name', 'Website');
    await type('Link 2 address', 'nova.example');
    await press('Remove link 1');
    expect(field('Link 1 name')).toHaveDisplayValue('Website');
    await press('Save');
    expect(svc.updateMyProfile).toHaveBeenCalledWith(
      expect.objectContaining({ links: [{ label: 'Website', url: 'https://nova.example' }] }),
    );
  });

  it('refuses an unsafe address', async () => {
    await open(musician, { links: [instagram] });
    await type('Link 1 address', 'javascript:alert(1)');
    await press('Save');
    expect(screen.getByText('Enter a valid web address (http or https).')).toBeOnTheScreen();
    expect(svc.updateMyProfile).not.toHaveBeenCalled();
  });

  it('stops offering new links at five', async () => {
    const links = [1, 2, 3, 4].map((n) => ({ label: `L${n}`, url: `https://example.com/${n}` }));
    await open(musician, { links });
    await press('Add link');
    expect(field('Link 5 name')).toBeOnTheScreen();
    expect(queryButton('Add link')).toBeNull();
  });
});

describe('EditProfileScreen: leaving', () => {
  it('lets the user leave freely when nothing changed', async () => {
    await open();
    expect(guard().active).toBe(false);
  });

  it('asks before throwing changes away', async () => {
    await open();
    await type('Bio', 'Draft');
    expect(guard().active).toBe(true);

    const repeat = jest.fn();
    await act(async () => guard().onPrevented({ repeat }));
    const [title, , buttons] = alertSpy.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('Discard changes?');
    expect(buttons.map((b) => b.text)).toEqual(['Keep editing', 'Discard']);
    expect(repeat).not.toHaveBeenCalled();

    await act(async () => buttons[1].onPress?.());
    expect(repeat).toHaveBeenCalledTimes(1);
  });

  it('does not ask after a successful save', async () => {
    let guardedWhenLeaving: boolean | null = null;
    mockRouter.back.mockImplementation(() => {
      guardedWhenLeaving = guard().active;
    });
    await open();
    await type('Display name', 'Taha A');
    await press('Save');
    expect(guardedWhenLeaving).toBe(false);
  });
});
