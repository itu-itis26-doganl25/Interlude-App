import { RoomChat } from '@/components/room/RoomChat';
import React from 'react';
import { Alert, type AlertButton } from 'react-native';
import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { useLocalSearchParams, usePreventRemove } from 'expo-router';
import RoomScreen from '@/app/room/[id]';
import { musicService } from '@/services';
import { mockUseAuth } from '../helpers/auth';
import { makeRoom, makeSong } from '../helpers/fixtures';
import { mockRouter } from '../helpers/mockRouter';
import { mockUseRoom } from '../helpers/room';
import { makeMember, makeMessage, makePlayback, makeRoomUser } from '../helpers/roomFixtures';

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
jest.mock('@/services', () => ({
  ...jest.requireActual('@/services'),
  musicService: { getBrowseFeed: jest.fn(), search: jest.fn() },
}));

const music = musicService as jest.Mocked<typeof musicService>;
const params = useLocalSearchParams as jest.Mock;
const prevent = usePreventRemove as jest.Mock;
const glass = makeSong({ id: 's2', title: 'Glass Horizon', artistName: 'Lumen' });
const paper = makeSong({ id: 's5', title: 'Paper Planes', artistName: 'Lumen' });
const me = makeRoomUser({ id: 'u1', displayName: 'Taha' });
const melis = makeRoomUser();
const hostRoom = makeRoom({ hostId: 'u1', hostName: 'Taha', listenerCount: 2 });
let alertSpy: jest.SpyInstance;

beforeEach(() => {
  params.mockReturnValue({ id: 'r1' });
  mockUseAuth();
  mockUseRoom();
  music.search.mockResolvedValue({ songs: [paper], albums: [], artists: [], rooms: [] });
  alertSpy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
});

afterEach(() => alertSpy.mockRestore());

const asHost = (o: Record<string, unknown> = {}) =>
  mockUseRoom({ isHost: true, room: hostRoom, ...o });

const button = (name: string | RegExp) => screen.getByRole('button', { name });
const noButton = (name: string | RegExp) =>
  expect(screen.queryByRole('button', { name })).toBeNull();
const press = (name: string) => fireEvent.press(button(name));
const input = () => screen.getByLabelText('Message');

// ----- status screens -----

describe('Room screen: status screens', () => {
  it('passes the id and the invite token to the hook', async () => {
    params.mockReturnValue({ id: 'r1', invite: 'tok' });
    const { useRoom } = jest.requireMock('@/hooks/use-room');
    await render(<RoomScreen />);
    expect(useRoom).toHaveBeenCalledWith('r1', 'tok');
  });

  it('shows that it is joining', async () => {
    mockUseRoom({ status: 'connecting', room: null, playback: null });
    await render(<RoomScreen />);
    expect(screen.getByText('Joining room…')).toBeOnTheScreen();
  });

  it('waits for approval and can cancel', async () => {
    mockUseRoom({ status: 'pending_approval', room: null, playback: null });
    await render(<RoomScreen />);
    expect(screen.getByText('Waiting for the host to let you in.')).toBeOnTheScreen();
    await press('Cancel');
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it.each([
    ['declined', null, 'The host declined your request.'],
    ['kicked', null, 'You were removed from this room.'],
    ['banned', null, 'You are banned from this room.'],
    ['ended', null, 'This room has ended.'],
    ['error', 'room_private', 'This room is private. Ask the host for an invite link.'],
    ['error', 'room_not_found', 'This room no longer exists.'],
    ['error', 'network', 'Could not join the room.'],
  ])('explains %s %s and leads back to the rooms', async (status, errorCode, message) => {
    mockUseRoom({ status, errorCode });
    await render(<RoomScreen />);
    expect(screen.getByText(message)).toBeOnTheScreen();
    expect(screen.queryByLabelText('Message')).toBeNull();
    expect(button('Back')).toBeOnTheScreen();
    await press('Back to rooms');
    expect(mockRouter.dismissTo).toHaveBeenCalledWith('/rooms');
  });

  it('offers a retry for network errors only', async () => {
    const room = mockUseRoom({ status: 'error', errorCode: 'network' });
    await render(<RoomScreen />);
    await press('Try again');
    expect(room.retry).toHaveBeenCalled();
    mockUseRoom({ status: 'error', errorCode: 'room_private' });
    await screen.rerender(<RoomScreen />);
    noButton('Try again');
  });
});

// ----- header and now playing -----

describe('Room screen: header and now playing', () => {
  it('shows the room, its host and the listener count', async () => {
    await render(<RoomScreen />);
    expect(screen.getByText('Late Night Lo-Fi')).toBeOnTheScreen();
    expect(screen.getByText('Hosted by melis')).toBeOnTheScreen();
    expect(button('Listeners, 2')).toBeOnTheScreen();
    await press('Leave room');
    expect(mockRouter.back).toHaveBeenCalled();
  });

  it('shows the current song with a read-only progress bar', async () => {
    await render(<RoomScreen />);
    expect(screen.getByText('Midnight Static')).toBeOnTheScreen();
    expect(screen.getByText('Nova Wave')).toBeOnTheScreen();
    expect(screen.getByRole('progressbar', { name: 'Song progress' })).toHaveAccessibilityValue({
      min: 0,
      max: 214_000,
      now: 30_000,
    });
    expect(screen.getByText('0:30')).toBeOnTheScreen();
    expect(screen.getByText('3:34')).toBeOnTheScreen();
    expect(screen.queryByRole('adjustable')).toBeNull();
  });

  it('gives listeners no playback controls', async () => {
    await render(<RoomScreen />);
    noButton('Pause');
    noButton('Play');
    noButton('Skip song');
    expect(button('Request song')).toBeOnTheScreen();
    noButton('Add song');
  });

  it('lets the host pause and skip', async () => {
    const room = asHost();
    await render(<RoomScreen />);
    await press('Pause');
    await press('Skip song');
    expect(room.playPause).toHaveBeenCalled();
    expect(room.skip).toHaveBeenCalled();
    expect(button('Add song')).toBeOnTheScreen();
    noButton('Request song');
  });

  it('offers Play while paused', async () => {
    asHost({ playback: makePlayback({ isPlaying: false }) });
    await render(<RoomScreen />);
    expect(button('Play')).toBeOnTheScreen();
    noButton('Pause');
  });

  it.each([
    [false, 'Waiting for the host to play something.'],
    [true, 'Add a song to start the music.'],
  ])('describes an empty room (host: %s)', async (isHost, message) => {
    const silent = makePlayback({ song: null, isPlaying: false });
    if (isHost) asHost({ playback: silent });
    else mockUseRoom({ playback: silent });
    await render(<RoomScreen />);
    expect(screen.getByText(message)).toBeOnTheScreen();
    expect(screen.queryByRole('progressbar')).toBeNull();
    noButton('Skip song');
  });

  it('hides Up next while the queue is empty', async () => {
    await render(<RoomScreen />);
    noButton('Open queue');
  });

  it.each([
    [[glass], 'Up next: Glass Horizon'],
    [[glass, paper, makeSong({ id: 's4' })], 'Up next: Glass Horizon +2'],
  ])('summarises the queue (%#)', async (queue, label) => {
    mockUseRoom({ queue });
    await render(<RoomScreen />);
    expect(screen.getByText(label)).toBeOnTheScreen();
  });

  it('opens and closes the queue panel', async () => {
    mockUseRoom({ queue: [glass, paper] });
    await render(<RoomScreen />);
    await press('Open queue');
    expect(screen.getByText('Queue')).toBeOnTheScreen();
    expect(screen.getByText('Paper Planes')).toBeOnTheScreen();
    await press('Close panel');
    expect(screen.queryByText('Queue')).toBeNull();
  });

  it('disables input and controls while reconnecting', async () => {
    asHost({ status: 'reconnecting' });
    await render(<RoomScreen />);
    expect(screen.getByText('Reconnecting…')).toBeOnTheScreen();
    expect(input().props.editable).toBe(false);
    for (const name of ['Send message', 'Add song', 'Pause', 'Skip song']) {
      expect(button(name)).toBeDisabled();
    }
  });

  it('notes that earlier messages are missing', async () => {
    mockUseRoom({ historyError: true });
    await render(<RoomScreen />);
    expect(screen.getByText("Couldn't load earlier messages.")).toBeOnTheScreen();
  });

  it.each([
    ['not_host', 'Only the host can do that.'],
    ['room_not_found', 'Something went wrong in the room.'],
  ])('alerts a command error (%s) and clears it', async (commandError, message) => {
    const room = mockUseRoom({ commandError });
    await render(<RoomScreen />);
    expect(alertSpy).toHaveBeenCalledWith('Room', message);
    expect(room.clearCommandError).toHaveBeenCalled();
  });
});

// ----- chat -----

describe('Room screen: chat', () => {
  it('shows an empty chat', async () => {
    await render(<RoomScreen />);
    expect(screen.getByText('No messages yet. Say hi!')).toBeOnTheScreen();
  });

  it('shows chat and system messages, without a name on own messages', async () => {
    mockUseRoom({
      messages: [
        makeMessage({ id: 'm1', text: 'Great pick!' }),
        makeMessage({ id: 'm2', author: me, text: 'Thanks' }),
        makeMessage({ id: 'm3', kind: 'system', author: null, text: 'melis is the host now.' }),
      ],
    });
    await render(<RoomScreen />);
    expect(screen.getByText('Great pick!')).toBeOnTheScreen();
    expect(screen.getByText('melis')).toBeOnTheScreen();
    // Your own messages carry no name; the side and colour tell them apart.
    expect(screen.queryByText('You')).toBeNull();
    expect(screen.getByText('melis is the host now.')).toBeOnTheScreen();
    expect(button('Options for melis')).toBeOnTheScreen();
    noButton('Options for Taha');
  });

  it('labels whispers in both directions', async () => {
    mockUseRoom({
      messages: [
        makeMessage({ id: 'm1', kind: 'whisper', to: me, text: 'to you' }),
        makeMessage({ id: 'm2', kind: 'whisper', author: me, to: melis, text: 'to her' }),
      ],
    });
    await render(<RoomScreen />);
    expect(screen.getByText('Whisper from melis')).toBeOnTheScreen();
    expect(screen.getByText('Whisper to melis')).toBeOnTheScreen();
  });

  it('offers no menu for someone who left', async () => {
    mockUseRoom({
      messages: [makeMessage({ author: makeRoomUser({ id: 'gone', displayName: 'Ada' }) })],
    });
    await render(<RoomScreen />);
    expect(screen.getByText('Ada')).toBeOnTheScreen();
    noButton('Options for Ada');
  });

  const request = (requestStatus: 'pending' | 'queued' | 'rejected') =>
    makeMessage({ id: 'm1', kind: 'request', song: paper, requestStatus, text: 'Requested' });
  const ADD = 'Add Paper Planes requested by melis to queue';
  const DECLINE = 'Decline Paper Planes requested by melis';

  it('lets the host answer a pending request', async () => {
    const room = asHost({ messages: [request('pending')] });
    await render(<RoomScreen />);
    expect(screen.getByText('melis requested')).toBeOnTheScreen();
    expect(screen.getByText('Paper Planes')).toBeOnTheScreen();
    await press(ADD);
    await press(DECLINE);
    expect(room.resolveRequest.mock.calls).toEqual([
      ['m1', true],
      ['m1', false],
    ]);
  });

  it('shows listeners that a request is waiting', async () => {
    mockUseRoom({ messages: [request('pending')] });
    await render(<RoomScreen />);
    expect(screen.getByText('Waiting for host')).toBeOnTheScreen();
    noButton(ADD);
    noButton(DECLINE);
  });

  it.each([
    ['queued', 'Added to queue'],
    ['rejected', 'Declined'],
  ] as const)('shows a %s request without actions', async (status, label) => {
    asHost({ messages: [request(status)] });
    await render(<RoomScreen />);
    expect(screen.getByText(label)).toBeOnTheScreen();
    noButton(ADD);
  });

  it('sends a message and clears the box', async () => {
    const room = mockUseRoom();
    await render(<RoomScreen />);
    expect(input().props.maxLength).toBe(300);
    await fireEvent.changeText(input(), 'hello');
    await press('Send message');
    expect(room.sendChat).toHaveBeenCalledWith('hello');
    expect(input()).toHaveDisplayValue('');
  });

  it('sends from the keyboard', async () => {
    const room = mockUseRoom();
    await render(<RoomScreen />);
    await fireEvent.changeText(input(), 'hello');
    await fireEvent(input(), 'submitEditing');
    expect(room.sendChat).toHaveBeenCalledWith('hello');
  });

  it('keeps the text when nothing was sent', async () => {
    mockUseRoom({ sendChat: jest.fn(() => false) });
    await render(<RoomScreen />);
    await fireEvent.changeText(input(), 'hello');
    await press('Send message');
    expect(input()).toHaveDisplayValue('hello');
  });
});

// ----- listeners and whisper -----

describe('Room screen: listeners and whisper', () => {
  const startWhisper = async () => {
    await press('Listeners, 2');
    await press('Options for melis');
    await press('Whisper');
  };

  it('lists the listeners and marks the host and the user', async () => {
    await render(<RoomScreen />);
    await press('Listeners, 2');
    expect(screen.getByText('Listeners')).toBeOnTheScreen();
    expect(screen.getByText('melis')).toBeOnTheScreen();
    expect(screen.getByText('Taha (you)')).toBeOnTheScreen();
    expect(screen.getByText('Host')).toBeOnTheScreen();
    noButton('Options for Taha');
  });

  it('replaces the list with the person menu', async () => {
    await render(<RoomScreen />);
    await press('Listeners, 2');
    await press('Options for melis');
    expect(screen.queryByText('Listeners')).toBeNull();
    expect(button('Whisper')).toBeOnTheScreen();
  });

  it('opens the same menu from a name in the chat', async () => {
    mockUseRoom({ messages: [makeMessage()] });
    await render(<RoomScreen />);
    await press('Options for melis');
    expect(button('Whisper')).toBeOnTheScreen();
  });

  it('whispers until the mode is cancelled', async () => {
    const room = mockUseRoom();
    await render(<RoomScreen />);
    await startWhisper();
    expect(screen.getByText('Whisper to melis')).toBeOnTheScreen();
    for (const text of ['first', 'second']) {
      await fireEvent.changeText(input(), text);
      await press('Send message');
    }
    expect(room.whisper.mock.calls).toEqual([
      ['u9', 'first'],
      ['u9', 'second'],
    ]);
    expect(room.sendChat).not.toHaveBeenCalled();
    await press('Cancel whisper');
    expect(screen.queryByText('Whisper to melis')).toBeNull();
    await fireEvent.changeText(input(), 'public');
    await press('Send message');
    expect(room.sendChat).toHaveBeenCalledWith('public');
  });

  it('keeps a whisper private when its target leaves', async () => {
    mockUseRoom();
    await render(<RoomScreen />);
    await startWhisper();
    await fireEvent.changeText(input(), 'a secret');
    const room = mockUseRoom({ members: [makeMember(me)] });
    await screen.rerender(<RoomScreen />);
    expect(screen.getByText('Whisper to melis')).toBeOnTheScreen();
    expect(screen.getByText('melis left the room.')).toBeOnTheScreen();
    await fireEvent(input(), 'submitEditing');
    expect(screen.getByText('melis left the room. Your whisper was not sent.')).toBeOnTheScreen();
    expect(input()).not.toHaveDisplayValue('');
    expect(room.sendChat).not.toHaveBeenCalled();
    expect(room.whisper).not.toHaveBeenCalled();
  });
});

// ----- song search -----

describe('Room screen: song search', () => {
  const search = async (query: string) =>
    fireEvent.changeText(screen.getByPlaceholderText('Search songs'), query);

  it('starts empty', async () => {
    await render(<RoomScreen />);
    await press('Request song');
    expect(screen.getByText('Request a song')).toBeOnTheScreen();
    expect(screen.getByText('Search for a song.')).toBeOnTheScreen();
    expect(music.search).not.toHaveBeenCalled();
  });

  it('requests the picked song and closes', async () => {
    const room = mockUseRoom();
    await render(<RoomScreen />);
    await press('Request song');
    await search('paper');
    await fireEvent.press(await screen.findByText('Paper Planes'));
    expect(room.requestSong).toHaveBeenCalledWith('s5');
    expect(room.addSong).not.toHaveBeenCalled();
    expect(screen.queryByText('Request a song')).toBeNull();
  });

  it('lets the host add the picked song', async () => {
    const room = asHost();
    await render(<RoomScreen />);
    await press('Add song');
    expect(screen.getByText('Add a song')).toBeOnTheScreen();
    await search('paper');
    await fireEvent.press(await screen.findByText('Paper Planes'));
    expect(room.addSong).toHaveBeenCalledWith('s5');
    expect(room.requestSong).not.toHaveBeenCalled();
  });

  it('says when nothing is found', async () => {
    music.search.mockResolvedValue({ songs: [], albums: [], artists: [], rooms: [] });
    await render(<RoomScreen />);
    await press('Request song');
    await search('zzz');
    expect(await screen.findByText('No songs found.')).toBeOnTheScreen();
  });

  it('shows a search error', async () => {
    music.search.mockRejectedValue(new Error('x'));
    await render(<RoomScreen />);
    await press('Request song');
    await search('zzz');
    expect(await screen.findByText('Search failed. Please try again.')).toBeOnTheScreen();
  });
});

// ----- starting song ("Listen together") -----

describe('Room screen: starting song', () => {
  const silent = () => makePlayback({ song: null, isPlaying: false });

  beforeEach(() => params.mockReturnValue({ id: 'r1', startSongId: 's1' }));

  it('is added once when the host enters an empty room', async () => {
    const room = asHost({ playback: silent() });
    await render(<RoomScreen />);
    await screen.rerender(<RoomScreen />);
    expect(room.addSong.mock.calls).toEqual([['s1']]);
  });

  it('waits until the room is live', async () => {
    const waiting = mockUseRoom({ status: 'connecting', room: null, playback: null });
    await render(<RoomScreen />);
    expect(waiting.addSong).not.toHaveBeenCalled();
    const room = asHost({ playback: silent() });
    await screen.rerender(<RoomScreen />);
    expect(room.addSong).toHaveBeenCalledWith('s1');
  });

  it('is ignored for listeners', async () => {
    const room = mockUseRoom({ playback: silent() });
    await render(<RoomScreen />);
    expect(room.addSong).not.toHaveBeenCalled();
  });

  it('is not added to a room that already had music', async () => {
    const playing = asHost();
    await render(<RoomScreen />);
    const later = asHost({ playback: silent() });
    await screen.rerender(<RoomScreen />);
    expect(playing.addSong).not.toHaveBeenCalled();
    expect(later.addSong).not.toHaveBeenCalled();
  });
});

// ----- leaving -----

describe('Room screen: leaving', () => {
  const lastPrevent = () => {
    const [enabled, callback] = prevent.mock.calls[prevent.mock.calls.length - 1];
    return { enabled, callback };
  };

  const tryToLeave = async () => {
    const repeat = jest.fn();
    await act(async () => {
      lastPrevent().callback({ data: { action: { type: 'GO_BACK' } }, repeat });
    });
    const [title, message, buttons] = alertSpy.mock.calls[alertSpy.mock.calls.length - 1] as [
      string,
      string,
      AlertButton[],
    ];
    return { repeat, title, message, buttons };
  };

  it.each([
    ['live', true],
    ['reconnecting', true],
    ['connecting', false],
    ['pending_approval', false],
    ['kicked', false],
    ['error', false],
  ])('guards leaving while %s: %s', async (status, guarded) => {
    mockUseRoom({ status });
    await render(<RoomScreen />);
    expect(lastPrevent().enabled).toBe(guarded);
  });

  it('leaves after confirming', async () => {
    const room = mockUseRoom();
    await render(<RoomScreen />);
    const { title, buttons, repeat } = await tryToLeave();
    expect(title).toBe('Leave room?');
    expect(buttons.map((b) => b.text)).toEqual(['Stay', 'Leave']);
    expect(room.leave).not.toHaveBeenCalled();
    await act(async () => {
      buttons[1].onPress?.();
    });
    expect(room.leave).toHaveBeenCalled();
    expect(repeat).toHaveBeenCalled();
    expect(lastPrevent().enabled).toBe(false);
  });

  it('stays when asked to', async () => {
    const room = mockUseRoom();
    await render(<RoomScreen />);
    const { buttons, repeat } = await tryToLeave();
    await act(async () => {
      buttons[0].onPress?.();
    });
    expect(room.leave).not.toHaveBeenCalled();
    expect(repeat).not.toHaveBeenCalled();
    expect(lastPrevent().enabled).toBe(true);
  });

  it('tells a listener they can come back', async () => {
    await render(<RoomScreen />);
    expect((await tryToLeave()).message).toBe('You can join again later.');
  });

  it('names the oldest other member as the next host', async () => {
    asHost({
      members: [
        makeMember(me, '2026-01-01T00:00:00.000Z'),
        makeMember({ id: 'u3', displayName: 'Ada' }, '2026-01-03T00:00:00.000Z'),
        makeMember(melis, '2026-01-02T00:00:00.000Z'),
      ],
    });
    await render(<RoomScreen />);
    expect((await tryToLeave()).message).toBe('melis will become the host.');
  });

  it('warns a lone host that the room will close', async () => {
    asHost({ members: [makeMember(me)] });
    await render(<RoomScreen />);
    expect((await tryToLeave()).message).toBe('The room will close.');
  });

  it('promises no immediate handover while offline', async () => {
    asHost({ status: 'reconnecting' });
    await render(<RoomScreen />);
    expect((await tryToLeave()).message).toBe(
      'You are offline. The room will be handed over shortly.',
    );
  });
});

describe('chat groups', () => {
  it('shows the name once for messages that follow each other', async () => {
    const ada = { id: 'u5', displayName: 'Ada', avatarUrl: null };
    const message = (id: string, text: string, second: number) => ({
      id,
      kind: 'chat' as const,
      author: ada,
      text,
      sentAt: `2026-12-16T12:00:0${second}.000Z`,
    });
    await render(
      <RoomChat
        messages={[message('1', 'first', 1), message('2', 'second', 2)]}
        joinRequests={[]}
        onResolveJoin={jest.fn()}
        userId="u1"
        memberIds={new Set(['u5'])}
        isHost={false}
        disabled={false}
        onPressUser={jest.fn()}
        onResolveRequest={jest.fn()}
      />,
    );
    expect(screen.getAllByText('Ada')).toHaveLength(1);
    expect(screen.getByText('second')).toBeOnTheScreen();
  });
});
