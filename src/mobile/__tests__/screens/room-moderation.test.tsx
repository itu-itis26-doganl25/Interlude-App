import React from 'react';
import { Alert, Share, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useLocalSearchParams } from 'expo-router';
import RoomScreen from '@/app/room/[id]';
import { mockUseAuth } from '../helpers/auth';
import { deferred } from '../helpers/deferred';
import { makeRoom } from '../helpers/fixtures';
import { mockUseRoom } from '../helpers/room';
import { makeJoinRequest, makeMessage } from '../helpers/roomFixtures';

jest.mock('expo-router', () => {
  const { mockRouter } = require('../helpers/mockRouter');
  return {
    useRouter: () => mockRouter,
    useLocalSearchParams: jest.fn(),
    usePreventRemove: jest.fn(),
  };
});
jest.mock('@/hooks/use-room');
jest.mock('@/providers/AuthProvider');

const hostRoom = makeRoom({ hostId: 'u1', hostName: 'Taha', listenerCount: 2 });
const LINK = 'interlude://room/r1';
let alertSpy: jest.SpyInstance;
let shareSpy: jest.SpyInstance;

beforeEach(() => {
  (useLocalSearchParams as jest.Mock).mockReturnValue({ id: 'r1' });
  mockUseAuth();
  mockUseRoom();
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  shareSpy = jest
    .spyOn(Share, 'share')
    .mockResolvedValue({ action: Share.sharedAction, activityType: undefined });
});

afterEach(() => {
  alertSpy.mockRestore();
  shareSpy.mockRestore();
});

const asHost = (o: Record<string, unknown> = {}) =>
  mockUseRoom({
    isHost: true,
    room: hostRoom,
    getInviteLink: jest.fn().mockResolvedValue(LINK),
    ...o,
  });

const button = (name: string) => screen.getByRole('button', { name });
const noButton = (name: string) => expect(screen.queryByRole('button', { name })).toBeNull();
const press = (name: string) => fireEvent.press(button(name));

const openMenu = async () => {
  await press('Listeners, 2');
  await press('Options for melis');
};

describe('Room screen: moderation', () => {
  it('offers listeners only a whisper', async () => {
    await render(<RoomScreen />);
    await openMenu();
    expect(button('Whisper')).toBeOnTheScreen();
    noButton('Kick');
    noButton('Ban');
  });

  it('kicks at once and closes the menu', async () => {
    const room = asHost();
    await render(<RoomScreen />);
    await openMenu();
    await press('Kick');
    expect(room.kick).toHaveBeenCalledWith('u9');
    expect(alertSpy).not.toHaveBeenCalled();
    noButton('Kick');
  });

  it('asks before banning', async () => {
    const room = asHost();
    await render(<RoomScreen />);
    await openMenu();
    await press('Ban');
    const [title, message, buttons] = alertSpy.mock.calls[0] as [string, string, AlertButton[]];
    expect(title).toBe('Ban melis?');
    expect(message).toBe("They won't be able to join this room again.");
    expect(buttons.map((b) => b.text)).toEqual(['Cancel', 'Ban']);
    expect(room.ban).not.toHaveBeenCalled();
    noButton('Kick');
    await act(async () => {
      buttons[1].onPress?.();
    });
    expect(room.ban).toHaveBeenCalledWith('u9');
  });

  it('updates the open menu when hosting changes', async () => {
    asHost();
    await render(<RoomScreen />);
    await openMenu();
    expect(button('Kick')).toBeOnTheScreen();
    mockUseRoom();
    await screen.rerender(<RoomScreen />);
    noButton('Kick');
    noButton('Ban');
    expect(button('Whisper')).toBeOnTheScreen();
  });

  it('disables kick and ban while reconnecting', async () => {
    asHost({ status: 'reconnecting' });
    await render(<RoomScreen />);
    await openMenu();
    expect(button('Kick')).toBeDisabled();
    expect(button('Ban')).toBeDisabled();
  });
});

describe('Room screen: join requests', () => {
  const ece = () => makeJoinRequest({ requestedAt: '2026-11-28T11:00:02.000Z' });

  it('lets the host approve or decline', async () => {
    const room = asHost({ joinRequests: [ece()] });
    await render(<RoomScreen />);
    expect(screen.getByText('Ece wants to join')).toBeOnTheScreen();
    expect(screen.queryByText('No messages yet. Say hi!')).toBeNull();
    await press('Approve Ece');
    await press('Decline Ece');
    expect(room.resolveJoin.mock.calls).toEqual([
      ['j1', true],
      ['j1', false],
    ]);
  });

  it('places the card in the chat by its time', async () => {
    asHost({
      joinRequests: [ece()],
      messages: [
        makeMessage({ id: 'm1', text: 'first', sentAt: '2026-11-28T11:00:01.000Z' }),
        makeMessage({ id: 'm2', text: 'second', sentAt: '2026-11-28T11:00:03.000Z' }),
      ],
    });
    await render(<RoomScreen />);
    const order = screen
      .getAllByText(/^(first|second|Ece wants to join)$/)
      .map((node) => node.props.children);
    expect(order).toEqual(['first', 'Ece wants to join', 'second']);
  });

  it('removes the card once the request is gone', async () => {
    asHost({ joinRequests: [ece()] });
    await render(<RoomScreen />);
    asHost({ joinRequests: [] });
    await screen.rerender(<RoomScreen />);
    expect(screen.queryByText('Ece wants to join')).toBeNull();
  });

  it('never shows requests to listeners', async () => {
    mockUseRoom({ joinRequests: [ece()] });
    await render(<RoomScreen />);
    expect(screen.queryByText('Ece wants to join')).toBeNull();
  });

  it('disables the answers while reconnecting', async () => {
    asHost({ status: 'reconnecting', joinRequests: [ece()] });
    await render(<RoomScreen />);
    expect(button('Approve Ece')).toBeDisabled();
    expect(button('Decline Ece')).toBeDisabled();
  });
});

describe('Room screen: invite link', () => {
  const MESSAGE = `Join my room "Late Night Lo-Fi" on Interlude: ${LINK}`;
  const ERROR = 'Could not create the invite link.';

  it('is hidden from listeners', async () => {
    await render(<RoomScreen />);
    noButton('Share invite link');
    await press('Listeners, 2');
    noButton('Invite people');
  });

  it('is shared from the header', async () => {
    asHost();
    await render(<RoomScreen />);
    await press('Share invite link');
    expect(shareSpy).toHaveBeenCalledWith({ message: MESSAGE });
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('is shared from the listeners panel', async () => {
    asHost();
    await render(<RoomScreen />);
    await press('Listeners, 2');
    await press('Invite people');
    expect(shareSpy).toHaveBeenCalledWith({ message: MESSAGE });
  });

  it('ignores a second tap while the link is loading', async () => {
    const d = deferred<string>();
    const room = asHost({ getInviteLink: jest.fn(() => d.promise) });
    await render(<RoomScreen />);
    await press('Share invite link');
    await press('Share invite link');
    expect(room.getInviteLink).toHaveBeenCalledTimes(1);
    await act(async () => {
      d.resolve(LINK);
    });
    expect(shareSpy).toHaveBeenCalledTimes(1);
  });

  it('reports a failed link and can try again', async () => {
    const getInviteLink = jest
      .fn()
      .mockRejectedValueOnce(new Error('x'))
      .mockResolvedValue(LINK);
    asHost({ getInviteLink });
    await render(<RoomScreen />);
    await press('Share invite link');
    expect(alertSpy).toHaveBeenCalledWith('Room', ERROR);
    expect(shareSpy).not.toHaveBeenCalled();
    await press('Share invite link');
    expect(shareSpy).toHaveBeenCalledTimes(1);
  });

  it('does nothing without a link', async () => {
    asHost({ getInviteLink: jest.fn().mockResolvedValue(null) });
    await render(<RoomScreen />);
    await press('Share invite link');
    expect(shareSpy).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('does not treat a dismissed share sheet as an error', async () => {
    shareSpy.mockResolvedValue({ action: Share.dismissedAction, activityType: undefined });
    asHost();
    await render(<RoomScreen />);
    await press('Share invite link');
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('is disabled while reconnecting', async () => {
    asHost({ status: 'reconnecting' });
    await render(<RoomScreen />);
    expect(button('Share invite link')).toBeDisabled();
    await press('Listeners, 2');
    expect(button('Invite people')).toBeDisabled();
  });
});
