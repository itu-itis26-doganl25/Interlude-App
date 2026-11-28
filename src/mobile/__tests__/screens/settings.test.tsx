import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react-native';
import SettingsScreen from '@/app/settings';
import { userService, type PrivacySettings } from '@/services';
import { mockRouter } from '../helpers/mockRouter';
import { mockUsePlayer } from '../helpers/player';

jest.mock('@/providers/PlayerProvider');
jest.mock('@/services', () => ({
  ...jest.requireActual('@/services'),
  userService: { getPrivacySettings: jest.fn(), updatePrivacySettings: jest.fn() },
}));

const svc = userService as jest.Mocked<typeof userService>;
const ALL_ON: PrivacySettings = { showListeningNow: true, showRecentlyPlayed: true };
const LOAD_ERROR = 'Could not load your privacy settings. Please try again.';
const SAVE_ERROR = 'Could not save this setting. Please try again.';

const toggle = (name: string) => screen.getByRole('switch', { name });
const queryToggle = (name: string) => screen.queryByRole('switch', { name });

let player: ReturnType<typeof mockUsePlayer>;
beforeEach(() => {
  player = mockUsePlayer();
  svc.getPrivacySettings.mockReset().mockResolvedValue(ALL_ON);
  svc.updatePrivacySettings
    .mockReset()
    .mockImplementation(async (patch) => ({ ...ALL_ON, ...patch }));
});

describe('SettingsScreen', () => {
  it('shows the privacy and playback switches with their explanations', async () => {
    await render(<SettingsScreen />);
    expect(await screen.findByRole('switch', { name: 'Show Listening now' })).toBeChecked();
    expect(toggle('Show Recently played')).toBeChecked();
    expect(toggle('Autoplay')).toBeChecked();
    expect(screen.getByText('Privacy')).toBeOnTheScreen();
    expect(screen.getByText('Playback')).toBeOnTheScreen();
    expect(
      screen.getByText(
        'Friends see the song you are playing, and can join if you are in a public room.',
      ),
    ).toBeOnTheScreen();
    expect(
      screen.getByText('Others see your recently played songs on your profile.'),
    ).toBeOnTheScreen();
    expect(screen.getByText('Keep playing similar songs when your queue ends')).toBeOnTheScreen();
  });

  it('shows the values the server has', async () => {
    svc.getPrivacySettings.mockResolvedValue({ ...ALL_ON, showRecentlyPlayed: false });
    await render(<SettingsScreen />);
    expect(await screen.findByRole('switch', { name: 'Show Recently played' })).not.toBeChecked();
    expect(toggle('Show Listening now')).toBeChecked();
  });

  it.each([
    ['Show Listening now', 'showListeningNow'],
    ['Show Recently played', 'showRecentlyPlayed'],
  ])('saves "%s" on its own', async (name, key) => {
    await render(<SettingsScreen />);
    await fireEvent.press(await screen.findByRole('switch', { name }));
    expect(svc.updatePrivacySettings).toHaveBeenCalledWith({ [key]: false });
    expect(toggle(name)).not.toBeChecked();
    expect(player.setAutoplay).not.toHaveBeenCalled();
  });

  it('puts the switch back and says so when saving fails', async () => {
    svc.updatePrivacySettings.mockRejectedValue(new Error('x'));
    await render(<SettingsScreen />);
    await fireEvent.press(await screen.findByRole('switch', { name: 'Show Listening now' }));
    expect(await screen.findByText(SAVE_ERROR)).toBeOnTheScreen();
    expect(toggle('Show Listening now')).toBeChecked();
  });

  it('changes the same Autoplay setting the player uses', async () => {
    await render(<SettingsScreen />);
    await fireEvent.press(toggle('Autoplay'));
    expect(player.setAutoplay).toHaveBeenCalledWith(false);
    expect(svc.updatePrivacySettings).not.toHaveBeenCalled();
  });

  it('shows Autoplay as off', async () => {
    player = mockUsePlayer({ autoplay: false });
    await render(<SettingsScreen />);
    expect(toggle('Autoplay')).not.toBeChecked();
    await fireEvent.press(toggle('Autoplay'));
    expect(player.setAutoplay).toHaveBeenCalledWith(true);
  });

  it('hides the privacy switches while they load, but not Autoplay', async () => {
    svc.getPrivacySettings.mockReturnValue(new Promise(() => {}));
    await render(<SettingsScreen />);
    expect(queryToggle('Show Listening now')).toBeNull();
    expect(queryToggle('Show Recently played')).toBeNull();
    expect(toggle('Autoplay')).toBeOnTheScreen();
  });

  it('keeps Autoplay usable when privacy cannot be loaded, and retries', async () => {
    svc.getPrivacySettings.mockRejectedValueOnce(new Error('x'));
    await render(<SettingsScreen />);
    expect(await screen.findByText(LOAD_ERROR)).toBeOnTheScreen();
    expect(queryToggle('Show Listening now')).toBeNull();
    await fireEvent.press(toggle('Autoplay'));
    expect(player.setAutoplay).toHaveBeenCalledWith(false);

    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('switch', { name: 'Show Listening now' })).toBeChecked();
    expect(screen.queryByText(LOAD_ERROR)).toBeNull();
  });

  it('opens profile editing', async () => {
    await render(<SettingsScreen />);
    await fireEvent.press(screen.getByRole('button', { name: 'Edit profile' }));
    expect(mockRouter.push).toHaveBeenCalledWith('/edit-profile');
  });

  it('leaves signing out and deleting the account on the profile', async () => {
    await render(<SettingsScreen />);
    await screen.findByRole('switch', { name: 'Show Listening now' });
    expect(screen.queryByText('Log out')).toBeNull();
    expect(screen.queryByText('Delete account')).toBeNull();
  });
});
