import React from 'react';
import { Alert } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import RoomsScreen from '@/app/(tabs)/rooms';
import { roomService } from '@/services';
import type { Room } from '@/types/models';
import { deferred } from '../helpers/deferred';
import { makeRoom } from '../helpers/fixtures';

let mockFocus: () => void = () => {};

jest.mock('expo-router', () => {
  const React = require('react');
  const { mockRouter } = require('../helpers/mockRouter');
  return {
    useRouter: () => mockRouter,
    useFocusEffect: (callback: () => void) => {
      mockFocus = callback;
      React.useEffect(callback, [callback]);
    },
  };
});

jest.mock('@/services', () => ({
  ...jest.requireActual('@/services'),
  roomService: { listRooms: jest.fn(), createRoom: jest.fn() },
}));

const svc = roomService as jest.Mocked<typeof roomService>;
const rooms = [
  makeRoom(),
  makeRoom({ id: 'r2', name: 'Indie Friday', hostName: 'melis', listenerCount: 54 }),
];
let alertSpy: jest.SpyInstance;

beforeEach(() => {
  svc.listRooms.mockResolvedValue(rooms);
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => alertSpy.mockRestore());

const card = (name: string) => screen.getByRole('button', { name: `Open room ${name}` });

describe('Rooms screen', () => {
  it('shows the title and the rooms in the order the service returns them', async () => {
    await render(<RoomsScreen />);
    expect(screen.getByText('Rooms')).toBeOnTheScreen();
    expect(await screen.findByText('Late Night Lo-Fi')).toBeOnTheScreen();
    const labels = screen
      .getAllByRole('button', { name: /^Open room / })
      .map((node) => node.props.accessibilityLabel);
    expect(labels).toEqual(['Open room Late Night Lo-Fi', 'Open room Indie Friday']);
  });

  it('stretches the cards to the full width', async () => {
    await render(<RoomsScreen />);
    await screen.findByText('Late Night Lo-Fi');
    expect(card('Late Night Lo-Fi')).toHaveStyle({ width: '100%' });
  });

  it('does not show the empty state while loading', async () => {
    svc.listRooms.mockReturnValue(deferred<Room[]>().promise);
    await render(<RoomsScreen />);
    expect(screen.queryByText('No live rooms right now.')).toBeNull();
  });

  it('shows an empty state with a way to create a room', async () => {
    svc.listRooms.mockResolvedValue([]);
    await render(<RoomsScreen />);
    expect(await screen.findByText('No live rooms right now.')).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Create a room' }));
    expect(alertSpy).toHaveBeenCalledWith('Create room', expect.any(String));
  });

  it('does not show the empty-state button when there are rooms', async () => {
    await render(<RoomsScreen />);
    await screen.findByText('Late Night Lo-Fi');
    expect(screen.queryByRole('button', { name: 'Create a room' })).toBeNull();
  });

  it('shows an error and recovers on retry', async () => {
    svc.listRooms.mockReset();
    svc.listRooms.mockRejectedValueOnce(new Error('x')).mockResolvedValue(rooms);
    await render(<RoomsScreen />);
    expect(
      await screen.findByText('Could not load rooms. Please try again.'),
    ).toBeOnTheScreen();
    await fireEvent.press(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByText('Late Night Lo-Fi')).toBeOnTheScreen();
  });

  // Temporary until the create screen arrives in R2.
  it('explains from the header button that creating rooms is coming', async () => {
    await render(<RoomsScreen />);
    await screen.findByText('Late Night Lo-Fi');
    await fireEvent.press(screen.getByRole('button', { name: 'Create room' }));
    expect(alertSpy).toHaveBeenCalledWith('Create room', expect.any(String));
  });

  // Temporary until the room screen arrives in R3.
  it('explains that opening a room is coming', async () => {
    await render(<RoomsScreen />);
    await screen.findByText('Late Night Lo-Fi');
    await fireEvent.press(card('Indie Friday'));
    expect(alertSpy).toHaveBeenCalledWith('Listening rooms', expect.any(String));
  });

  it('reloads the list on pull to refresh', async () => {
    await render(<RoomsScreen />);
    const list = await screen.findByTestId('rooms-list');
    svc.listRooms.mockResolvedValue([makeRoom({ id: 'r3', name: 'Study Beats' })]);
    await act(async () => {
      list.props.refreshControl.props.onRefresh();
    });
    expect(await screen.findByText('Study Beats')).toBeOnTheScreen();
  });

  it('loads once on first focus and reloads on later focuses', async () => {
    await render(<RoomsScreen />);
    await screen.findByText('Late Night Lo-Fi');
    expect(svc.listRooms).toHaveBeenCalledTimes(1);
    svc.listRooms.mockResolvedValue([makeRoom({ id: 'r3', name: 'Study Beats' })]);
    await act(async () => {
      mockFocus();
    });
    expect(svc.listRooms).toHaveBeenCalledTimes(2);
    expect(await screen.findByText('Study Beats')).toBeOnTheScreen();
  });
});