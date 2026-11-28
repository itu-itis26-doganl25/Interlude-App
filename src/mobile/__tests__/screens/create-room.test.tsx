import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import CreateRoomScreen from '@/app/room/create';
import { roomService } from '@/services';
import type { Room } from '@/types/models';
import { useLocalSearchParams } from 'expo-router';
import { deferred } from '../helpers/deferred';
import { makeRoom } from '../helpers/fixtures';
import { mockRouter } from '../helpers/mockRouter';

jest.mock('@/services', () => ({
  ...jest.requireActual('@/services'),
  roomService: { createRoom: jest.fn() },
}));

const svc = roomService as jest.Mocked<typeof roomService>;
const PUBLIC_NOTE = 'Anyone can find and join this room.';
const PRIVATE_NOTE = 'Hidden from lists. People join only with your invite link.';
const APPROVE_OFF = 'You approve each person before they join.';
const APPROVE_ON = 'People with the link join right away.';
const NAME_ERROR = 'Room name must be at least 3 characters.';
let alertSpy: jest.SpyInstance;

beforeEach(() => {
  (useLocalSearchParams as jest.Mock).mockReturnValue({});
  svc.createRoom.mockResolvedValue(makeRoom({ id: 'r9' }));
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => alertSpy.mockRestore());

const nameInput = () => screen.getByLabelText('Room name');
const tab = (name: string) => screen.getByRole('tab', { name });
const autoApprove = () => screen.getByRole('switch', { name: 'Auto-approve' });
const createButton = () => screen.getByRole('button', { name: 'Create room' });
const closeButton = () => screen.getByRole('button', { name: 'Close' });
const typeName = (value: string) => fireEvent.changeText(nameInput(), value);

describe('Create room screen', () => {
  it('starts as an empty public room form', async () => {
    await render(<CreateRoomScreen />);
    expect(screen.getByText('New room')).toBeOnTheScreen();
    expect(nameInput()).toHaveDisplayValue('');
    expect(tab('Public')).toBeSelected();
    expect(screen.getByText(PUBLIC_NOTE)).toBeOnTheScreen();
    expect(screen.queryByRole('switch', { name: 'Auto-approve' })).toBeNull();
    expect(createButton()).toBeOnTheScreen();
  });

  it('focuses the name field and limits its length', async () => {
    await render(<CreateRoomScreen />);
    expect(nameInput().props.autoFocus).toBe(true);
    expect(nameInput().props.maxLength).toBe(40);
    expect(nameInput().props.returnKeyType).toBe('done');
  });

  it('counts the typed characters', async () => {
    await render(<CreateRoomScreen />);
    expect(screen.getByText('0/40')).toBeOnTheScreen();
    await typeName('Jazz!');
    expect(screen.getByText('5/40')).toBeOnTheScreen();
  });

  it('shows the auto-approve switch only for private rooms, off by default', async () => {
    await render(<CreateRoomScreen />);
    await fireEvent.press(tab('Private'));
    expect(tab('Private')).toBeSelected();
    expect(screen.getByText(PRIVATE_NOTE)).toBeOnTheScreen();
    expect(screen.queryByText(PUBLIC_NOTE)).toBeNull();
    expect(autoApprove()).not.toBeChecked();
    expect(screen.getByText(APPROVE_OFF)).toBeOnTheScreen();
  });

  it('explains auto-approve and keeps its value across visibility changes', async () => {
    await render(<CreateRoomScreen />);
    await fireEvent.press(tab('Private'));
    await fireEvent(autoApprove(), 'valueChange', true);
    expect(autoApprove()).toBeChecked();
    expect(screen.getByText(APPROVE_ON)).toBeOnTheScreen();
    await fireEvent.press(tab('Public'));
    await fireEvent.press(tab('Private'));
    expect(autoApprove()).toBeChecked();
  });

  it('shows a name error and clears it when typing', async () => {
    await render(<CreateRoomScreen />);
    await typeName('ab');
    await fireEvent.press(createButton());
    expect(screen.getByText(NAME_ERROR)).toBeOnTheScreen();
    expect(svc.createRoom).not.toHaveBeenCalled();
    await typeName('abc');
    expect(screen.queryByText(NAME_ERROR)).toBeNull();
  });

  it('creates a public room and opens it', async () => {
    await render(<CreateRoomScreen />);
    await typeName('Sunday Jazz');
    await fireEvent.press(createButton());
    expect(svc.createRoom).toHaveBeenCalledWith({
      name: 'Sunday Jazz',
      visibility: 'public',
      autoApprove: true,
    });
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: '/room/[id]',
      params: { id: 'r9' },
    });
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('shows no starting song by default', async () => {
    await render(<CreateRoomScreen />);
    expect(screen.queryByText(/^Starts with:/)).toBeNull();
  });

  it('carries the starting song into the new room', async () => {
    (useLocalSearchParams as jest.Mock).mockReturnValue({
      songId: 's1',
      songTitle: 'Midnight Static',
    });
    await render(<CreateRoomScreen />);
    expect(screen.getByText('Starts with: Midnight Static')).toBeOnTheScreen();
    await typeName('Sunday Jazz');
    await fireEvent.press(createButton());
    expect(mockRouter.replace).toHaveBeenCalledWith({
      pathname: '/room/[id]',
      params: { id: 'r9', startSongId: 's1' },
    });
  });

  it.each([false, true])('creates a private room with auto-approve %s', async (approve) => {
    await render(<CreateRoomScreen />);
    await typeName('Sunday Jazz');
    await fireEvent.press(tab('Private'));
    if (approve) await fireEvent(autoApprove(), 'valueChange', true);
    await fireEvent.press(createButton());
    expect(svc.createRoom).toHaveBeenCalledWith({
      name: 'Sunday Jazz',
      visibility: 'private',
      autoApprove: approve,
    });
  });

  it('submits from the keyboard', async () => {
    await render(<CreateRoomScreen />);
    await typeName('Sunday Jazz');
    await fireEvent(nameInput(), 'submitEditing');
    expect(svc.createRoom).toHaveBeenCalledTimes(1);
  });

  it('keeps the values and shows an error when creating fails', async () => {
    svc.createRoom.mockRejectedValue(new Error('network'));
    await render(<CreateRoomScreen />);
    await typeName('Sunday Jazz');
    await fireEvent.press(tab('Private'));
    await fireEvent.press(createButton());
    expect(
      await screen.findByText('Could not create the room. Please try again.'),
    ).toBeOnTheScreen();
    expect(nameInput()).toHaveDisplayValue('Sunday Jazz');
    expect(tab('Private')).toBeSelected();
    expect(mockRouter.back).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('closes from the header', async () => {
    await render(<CreateRoomScreen />);
    await fireEvent.press(closeButton());
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('blocks closing and shows loading while creating', async () => {
    const d = deferred<Room>();
    svc.createRoom.mockReturnValue(d.promise);
    await render(<CreateRoomScreen />);
    await typeName('Sunday Jazz');
    await fireEvent.press(createButton());
    expect(closeButton()).toBeDisabled();
    expect(screen.queryByRole('button', { name: 'Create room' })).toBeNull();
    await fireEvent.press(closeButton());
    expect(mockRouter.back).not.toHaveBeenCalled();
    await act(async () => {
      d.resolve(makeRoom({ id: 'r9' }));
    });
    expect(mockRouter.replace).toHaveBeenCalledTimes(1);
  });

  it('does not navigate or alert when the screen is already gone', async () => {
    const d = deferred<Room>();
    svc.createRoom.mockReturnValue(d.promise);
    await render(<CreateRoomScreen />);
    await typeName('Sunday Jazz');
    await fireEvent.press(createButton());
    await screen.unmount();
    await act(async () => {
      d.resolve(makeRoom({ id: 'r9' }));
    });
    expect(mockRouter.replace).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
  });
});