import React from 'react';
import { Alert, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useLocalSearchParams, usePreventRemove } from 'expo-router';
import RoomScreen from '@/app/room/[id]';
import { useRoom } from '@/hooks/use-room';
import { claimActiveRoom, getActiveRoom } from '@/stores/active-room';
import { peekPendingInvite, setPendingInvite, takePendingInvite } from '@/stores/pending-invite';
import { mockUseAuth } from '../helpers/auth';
import { makeRoom } from '../helpers/fixtures';
import { mockRouter } from '../helpers/mockRouter';
import { mockUseRoom } from '../helpers/room';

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

const params = useLocalSearchParams as jest.Mock;
const prevent = usePreventRemove as jest.Mock;
const hook = useRoom as jest.Mock;
const SWITCH = 'Leave this room and join the other one?';
let alertSpy: jest.SpyInstance;
let unclaim: (() => void) | undefined;

beforeEach(() => {
  params.mockReturnValue({ id: 'r1' });
  mockRouter.canGoBack.mockReturnValue(true);
  mockUseAuth();
  mockUseRoom();
  takePendingInvite();
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => {
  unclaim?.();
  unclaim = undefined;
  alertSpy.mockRestore();
});

const lastAlert = () => {
  const [title, message, buttons] = alertSpy.mock.calls[alertSpy.mock.calls.length - 1] as [
    string,
    string,
    AlertButton[],
  ];
  return { title, message, buttons };
};

const choose = (index: number) =>
  act(async () => {
    lastAlert().buttons[index].onPress?.();
  });

const joinedRooms = () => hook.mock.calls.map(([id]) => id);

/** Pretends another room screen is already open underneath. */
function openElsewhere(roomId: string, note: string | null = null) {
  const entry = {
    roomId,
    leaveNote: () => note,
    release: jest.fn(() => unclaim?.()),
  };
  unclaim = claimActiveRoom(entry);
  return entry;
}

describe('Room screen: registering the open room', () => {
  it.each(['connecting', 'pending_approval', 'live', 'reconnecting'])(
    'counts as open while %s',
    async (status) => {
      mockUseRoom({ status });
      await render(<RoomScreen />);
      expect(getActiveRoom()?.roomId).toBe('r1');
    },
  );

  it.each(['declined', 'kicked', 'banned', 'ended', 'error'])(
    'does not count once %s',
    async (status) => {
      mockUseRoom({ status });
      await render(<RoomScreen />);
      expect(getActiveRoom()).toBeNull();
    },
  );

  it('is forgotten when the screen closes', async () => {
    await render(<RoomScreen />);
    await screen.unmount();
    expect(getActiveRoom()).toBeNull();
  });

  it('can be released from outside without another question', async () => {
    const room = mockUseRoom();
    await render(<RoomScreen />);
    await act(async () => {
      getActiveRoom()?.release();
    });
    expect(room.leave).toHaveBeenCalled();
    expect(prevent.mock.calls[prevent.mock.calls.length - 1][0]).toBe(false);
    expect(getActiveRoom()).toBeNull();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('tells a switching host who takes over', async () => {
    mockUseRoom({ isHost: true, room: makeRoom({ hostId: 'u1' }) });
    await render(<RoomScreen />);
    expect(getActiveRoom()?.leaveNote()).toBe('melis will become the host.');
  });

  it('has no note for a listener', async () => {
    await render(<RoomScreen />);
    expect(getActiveRoom()?.leaveNote()).toBeNull();
  });

  it('clears the pending invite for this room only', async () => {
    setPendingInvite({ roomId: 'r1' });
    await render(<RoomScreen />);
    expect(peekPendingInvite()).toBeNull();
  });
});

describe('Room screen: a second room screen', () => {
  it('closes a duplicate of the open room without joining', async () => {
    openElsewhere('r1');
    await render(<RoomScreen />);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
    expect(hook).not.toHaveBeenCalled();
    expect(alertSpy).not.toHaveBeenCalled();
  });

  it('asks before joining another room', async () => {
    openElsewhere('r2', 'melis will become the host.');
    await render(<RoomScreen />);
    expect(lastAlert().title).toBe('Switch rooms?');
    expect(lastAlert().message).toBe(`${SWITCH} melis will become the host.`);
    expect(lastAlert().buttons.map((b) => b.text)).toEqual(['Stay', 'Switch']);
    expect(hook).not.toHaveBeenCalled();
  });

  it('stays in the current room', async () => {
    const current = openElsewhere('r2');
    await render(<RoomScreen />);
    expect(lastAlert().message).toBe(SWITCH);
    await choose(0);
    expect(mockRouter.back).toHaveBeenCalled();
    expect(current.release).not.toHaveBeenCalled();
    expect(hook).not.toHaveBeenCalled();
  });

  it('leaves the old room and then opens the new one', async () => {
    params.mockReturnValue({ id: 'r1', invite: 'tok' });
    const current = openElsewhere('r2');
    await render(<RoomScreen />);
    await choose(1);
    const target = { pathname: '/room/[id]', params: { id: 'r1', invite: 'tok' } };
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/rooms');
    expect(mockRouter.push).toHaveBeenCalledWith(target);
    expect(current.release.mock.invocationCallOrder[0]).toBeLessThan(
      mockRouter.dismissTo.mock.invocationCallOrder[0],
    );
    expect(mockRouter.dismissTo.mock.invocationCallOrder[0]).toBeLessThan(
      mockRouter.push.mock.invocationCallOrder[0],
    );
    expect(hook).not.toHaveBeenCalled();
  });
});

describe('Room screen: the link changes the open screen', () => {
  const changeTo = async (id: string) => {
    params.mockReturnValue({ id });
    await screen.rerender(<RoomScreen />);
  };

  it('keeps the current room until the user decides', async () => {
    await render(<RoomScreen />);
    await changeTo('r2');
    expect(lastAlert().title).toBe('Switch rooms?');
    expect(joinedRooms()).not.toContain('r2');
  });

  it('restores the old address on Stay', async () => {
    await render(<RoomScreen />);
    await changeTo('r2');
    await choose(0);
    expect(mockRouter.setParams).toHaveBeenCalledWith({ id: 'r1', invite: undefined });
    expect(joinedRooms()).not.toContain('r2');
  });

  it('joins the new room on Switch', async () => {
    await render(<RoomScreen />);
    await changeTo('r2');
    await choose(1);
    expect(joinedRooms()).toContain('r2');
    expect(mockRouter.push).not.toHaveBeenCalled();
  });

  it('switches without asking when the old room is already over', async () => {
    mockUseRoom({ status: 'ended' });
    await render(<RoomScreen />);
    await changeTo('r2');
    expect(alertSpy).not.toHaveBeenCalled();
    expect(joinedRooms()).toContain('r2');
  });
});

describe('Room screen: no screen to go back to', () => {
  beforeEach(() => mockRouter.canGoBack.mockReturnValue(false));

  const pressName = (name: string) => fireEvent.press(screen.getByRole('button', { name }));

  it('confirms and then goes to the rooms tab', async () => {
    const room = mockUseRoom();
    await render(<RoomScreen />);
    await pressName('Leave room');
    expect(lastAlert().title).toBe('Leave room?');
    expect(mockRouter.back).not.toHaveBeenCalled();
    await choose(1);
    expect(room.leave).toHaveBeenCalled();
    expect(mockRouter.replace).toHaveBeenCalledWith('/rooms');
  });

  it('stays when asked to', async () => {
    const room = mockUseRoom();
    await render(<RoomScreen />);
    await pressName('Leave room');
    await choose(0);
    expect(room.leave).not.toHaveBeenCalled();
    expect(mockRouter.replace).not.toHaveBeenCalled();
  });

  it.each([
    ['ended', 'Back'],
    ['pending_approval', 'Cancel'],
  ])('leaves the %s screen with "%s"', async (status, name) => {
    mockUseRoom({ status });
    await render(<RoomScreen />);
    await pressName(name);
    expect(mockRouter.replace).toHaveBeenCalledWith('/rooms');
    expect(mockRouter.back).not.toHaveBeenCalled();
  });
});
