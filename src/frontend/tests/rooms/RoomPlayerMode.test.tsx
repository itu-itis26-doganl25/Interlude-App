// Player room mode (WBS-8.2, WBS-11.2): in a room the player bar follows the
// room's song with only the volume under your control. The room audio keeps
// playing when you leave the room page, until you leave the room itself.

import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { SessionProvider } from '../../src/auth/SessionContext';
import { PlayerContext } from '../../src/features/player/PlayerContext';
import type { PlayerContextValue } from '../../src/features/player/PlayerContext';
import { PlayerControls } from '../../src/features/player/PlayerControls';
import { PlayerBar } from '../../src/components/PlayerBar';
import { roomsApi } from '../../src/features/rooms/api';
import { RoomListening } from '../../src/features/rooms/RoomListening';
import type { RoomMediaState } from '../../src/features/rooms/roomMediaConnection';
import { RoomNowPlaying } from '../../src/features/rooms/RoomNowPlaying';
import { roomPlayback } from '../../src/features/rooms/roomPlayback';
import type { RoomPlayback } from '../../src/features/rooms/roomPlayback';
import { useRoomMedia } from '../../src/features/rooms/useRoomMedia';

vi.mock('../../src/features/rooms/useRoomMedia', () => ({ useRoomMedia: vi.fn() }));

function player(overrides: Partial<PlayerContextValue> = {}): PlayerContextValue {
  return {
    queue: { tracks: [], index: -1 },
    track: null,
    status: 'idle',
    position: 0,
    duration: 0,
    volume: 1,
    muted: false,
    error: '',
    repeat: 'off',
    shuffle: false,
    playTracks: vi.fn(),
    enqueue: vi.fn(),
    remove: vi.fn(),
    play: vi.fn(),
    pause: vi.fn(),
    next: vi.fn(),
    previous: vi.fn(),
    seek: vi.fn(),
    setVolume: vi.fn(),
    toggleMute: vi.fn(),
    setRepeat: vi.fn(),
    setShuffle: vi.fn(),
    retry: vi.fn(),
    ...overrides,
  };
}

const midnight: RoomMediaState = {
  playing: true, position: 65, duration: 200, song: { id: 4, title: 'Midnight' }, targetMs: 0,
};

function media(state: RoomMediaState | null = midnight, status: 'connected' | 'closed' = 'connected') {
  vi.mocked(useRoomMedia).mockReturnValue({ status, state, blocked: false, startAudio: vi.fn() });
}

class MockWebSocket {
  static instances: MockWebSocket[] = [];
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;

  readyState = MockWebSocket.OPEN;
  onopen: (() => void) | null = null;
  onmessage: ((event: MessageEvent) => void) | null = null;
  onclose: ((event: CloseEvent) => void) | null = null;
  send = vi.fn();
  close = vi.fn(() => {
    this.readyState = MockWebSocket.CLOSED;
  });

  constructor(public readonly url: string) {
    MockWebSocket.instances.push(this);
    queueMicrotask(() => {
      if (this.readyState === MockWebSocket.OPEN) this.onopen?.();
    });
  }

  emit(type: string, payload: Record<string, unknown> = {}) {
    act(() => {
      this.onmessage?.(new MessageEvent('message', { data: JSON.stringify({ type, payload }) }));
    });
  }

  serverClose(code: number) {
    act(() => {
      this.readyState = MockWebSocket.CLOSED;
      this.onclose?.(new CloseEvent('close', { code }));
    });
  }

  sent(type: string) {
    return this.send.mock.calls
      .map(([data]) => JSON.parse(String(data)))
      .filter((m: { type: string }) => m.type === type);
  }
}

const open = () => MockWebSocket.instances.filter((s) => s.readyState === MockWebSocket.OPEN);

/** The app: room audio, the player bar and, when `onPage`, room 3's page. */
function App({ onPage, value = player() }: { onPage: boolean; value?: PlayerContextValue }) {
  return (
    <SessionProvider initialValue={{ status: 'authenticated', role: 'listener', userId: '7' }}>
      <MemoryRouter>
        <PlayerContext.Provider value={value}>
          {onPage && (
            <RoomNowPlaying roomId="3" roomName="Friday Night" enabled fallbackSong={null} />
          )}
          <PlayerControls />
          <RoomListening />
        </PlayerContext.Provider>
      </MemoryRouter>
    </SessionProvider>
  );
}

beforeEach(() => {
  MockWebSocket.instances = [];
  vi.stubGlobal('WebSocket', MockWebSocket);
  roomPlayback.setVolume(1);
  media();
});

afterEach(() => {
  cleanup();
  roomPlayback.stopListening();
  roomPlayback.set(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('Listening to a room', () => {
  it("publishes the room's song while you are in the room", () => {
    render(<App onPage />);
    expect(useRoomMedia).toHaveBeenLastCalledWith({ roomId: '3', enabled: true });
    expect(roomPlayback.get()).toEqual({
      roomId: '3',
      roomName: 'Friday Night',
      song: { id: 4, title: 'Midnight' },
      playing: true,
      position: 65,
      duration: 200,
      status: 'connected',
      state: midnight,
    });
  });

  it('synchronizes local room mute with the player bar without pausing the room', () => {
    render(<App onPage />);
    const playback = roomPlayback.get();
    act(() => roomPlayback.setVolume(0.4));

    fireEvent.click(screen.getByRole('button', { name: 'Mute room audio' }));
    expect(roomPlayback.getVolume()).toEqual({ volume: 0.4, muted: true });
    expect(screen.getByRole('button', { name: 'Unmute room audio' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Unmute' })).toBeInTheDocument();
    expect(roomPlayback.get()).toBe(playback);
    expect(roomPlayback.get()?.playing).toBe(true);

    fireEvent.click(screen.getByRole('button', { name: 'Unmute' }));
    expect(roomPlayback.getVolume()).toEqual({ volume: 0.4, muted: false });
    expect(screen.getByRole('button', { name: 'Mute room audio' })).toBeInTheDocument();
    expect(roomPlayback.get()?.playing).toBe(true);
  });

  it('lets hosts mute their own room audio without sending a playback command', () => {
    const command = vi.fn().mockReturnValue(true);
    render(
      <MemoryRouter>
        <RoomNowPlaying
          roomId="3" roomName="Friday Night" enabled fallbackSong={midnight.song}
          host={{ queueLength: 1, connected: true, onCommand: command }}
        />
      </MemoryRouter>,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Mute room audio' }));
    expect(roomPlayback.getVolume().muted).toBe(true);
    expect(command).not.toHaveBeenCalled();
  });

  it('does not listen for people outside the room', () => {
    render(
      <SessionProvider initialValue={{ status: 'authenticated', role: 'listener', userId: '7' }}>
        <MemoryRouter>
          <RoomNowPlaying roomId="3" roomName="Friday Night" enabled={false} fallbackSong={null} />
          <RoomListening />
        </MemoryRouter>
      </SessionProvider>,
    );
    expect(useRoomMedia).toHaveBeenLastCalledWith({ roomId: '', enabled: false });
    expect(roomPlayback.get()).toBeNull();
    expect(screen.queryByRole('button', { name: 'Mute room audio' })).not.toBeInTheDocument();
  });

  it('keeps playing when you go to another page', () => {
    const { rerender } = render(<App onPage />);
    expect(open()).toHaveLength(0); // the room page has its own socket

    rerender(<App onPage={false} />);
    expect(useRoomMedia).toHaveBeenLastCalledWith({ roomId: '3', enabled: true });
    expect(screen.getByText('Midnight')).toBeInTheDocument();
    // A socket keeps you in the room while you are away.
    expect(open()).toHaveLength(1);
    expect(open()[0].url).toMatch(/\/ws\/rooms\/3\/$/);

    rerender(<App onPage />);
    expect(open()).toHaveLength(0);
  });

  it('stops when you are removed or the room closes while you are away', () => {
    const { rerender } = render(<App onPage />);
    rerender(<App onPage={false} />);
    open()[0].emit('room.removed', { banned: false });
    expect(roomPlayback.getSession()).toBeNull();
    expect(screen.queryByText('Playing in')).not.toBeInTheDocument();
    expect(screen.getByText('Nothing playing yet')).toBeInTheDocument();
  });

  it('stops when the room socket is refused', () => {
    const { rerender } = render(<App onPage />);
    rerender(<App onPage={false} />);
    open()[0].serverClose(4404);
    expect(roomPlayback.getSession()).toBeNull();
  });

  it('stops when the media server no longer lets you in', () => {
    const { rerender } = render(<App onPage />);
    media(null, 'closed');
    rerender(<App onPage />);
    expect(roomPlayback.getSession()).toBeNull();
  });

  it('pauses your own music on the room page', () => {
    const value = player({ status: 'playing' });
    render(<App onPage value={value} />);
    expect(value.pause).toHaveBeenCalled();
  });

  it('leaves the room when you play your own music elsewhere', () => {
    const leave = vi.spyOn(roomsApi, 'leave').mockResolvedValue(undefined);
    const { rerender } = render(<App onPage />);
    rerender(<App onPage={false} />);

    const value = player({ status: 'loading' });
    rerender(<App onPage={false} value={value} />);
    expect(value.pause).not.toHaveBeenCalled();
    expect(leave).toHaveBeenCalledWith('3');
    expect(roomPlayback.getSession()).toBeNull();
  });

  it("plays the next song for the host while they're away", () => {
    const nearEnd = { ...midnight, position: 199.5 };
    media(nearEnd);
    const { rerender } = render(<App onPage />);
    rerender(<App onPage={false} />);
    const socket = open()[0];
    socket.emit('room.snapshot', { host: { id: 7 }, queue: [{ id: 1 }] });

    media({ ...nearEnd, playing: false, position: 0 });
    rerender(<App onPage={false} />);
    expect(socket.sent('playback.next')).toEqual([
      { type: 'playback.next', payload: { after: 4 } },
    ]);
  });

  it('a co-host away from the page says the song ended too', () => {
    const nearEnd = { ...midnight, position: 199.5 };
    media(nearEnd);
    const { rerender } = render(<App onPage />);
    rerender(<App onPage={false} />);
    const socket = open()[0];
    socket.emit('room.snapshot', {
      host: { id: 1 },
      participants: [{ user: { id: 7 }, is_cohost: true }],
      queue: [{ id: 1 }],
    });

    media({ ...nearEnd, playing: false, position: 0 });
    rerender(<App onPage={false} />);
    expect(socket.sent('playback.next')).toEqual([
      { type: 'playback.next', payload: { after: 4 } },
    ]);
  });

  it('listeners never move the queue on', () => {
    const nearEnd = { ...midnight, position: 199.5 };
    media(nearEnd);
    const { rerender } = render(<App onPage />);
    rerender(<App onPage={false} />);
    const socket = open()[0];
    socket.emit('room.snapshot', { host: { id: 1 }, queue: [{ id: 1 }] });

    media({ ...nearEnd, playing: false, position: 0 });
    rerender(<App onPage={false} />);
    expect(socket.sent('playback.next')).toHaveLength(0);
  });
});

describe('Player bar in room mode', () => {
  function showRoom(overrides: Partial<RoomPlayback> = {}) {
    roomPlayback.set({
      roomId: '3', roomName: 'Friday Night', song: { id: 4, title: 'Midnight' },
      playing: true, position: 65, duration: 200, status: 'connected', state: null,
      ...overrides,
    });
  }

  function renderBar() {
    return render(
      <MemoryRouter>
        <PlayerContext.Provider value={player()}>
          <PlayerControls />
        </PlayerContext.Provider>
      </MemoryRouter>,
    );
  }

  it("shows the room's song and progress with only volume controls", () => {
    showRoom();
    renderBar();

    expect(screen.getByText('Midnight')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Friday Night' })).toHaveAttribute('href', '/rooms/3');
    expect(screen.getByText('1:05')).toBeInTheDocument();
    expect(screen.getByLabelText('Room playback position')).toHaveAttribute('value', '65');
    expect(screen.queryByRole('button', { name: /^(Play|Pause|Next track|Previous track)$/ }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'Playback position' })).not.toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Volume' })).toBeInTheDocument();
  });

  it('says when the host paused', () => {
    showRoom({ playing: false });
    renderBar();
    expect(screen.getByText('Paused by the host')).toBeInTheDocument();
  });

  it('changes and mutes your room volume', () => {
    showRoom({ song: null, playing: false, position: 0, duration: 0 });
    renderBar();
    expect(screen.getByText('Waiting for the host')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('slider', { name: 'Volume' }), { target: { value: '0.4' } });
    expect(roomPlayback.getVolume()).toEqual({ volume: 0.4, muted: false });

    fireEvent.click(screen.getByRole('button', { name: 'Mute' }));
    expect(roomPlayback.getVolume().muted).toBe(true);
    expect(screen.getByRole('button', { name: 'Unmute' })).toBeInTheDocument();
  });

  it('restores the room volume after volume zero and unmutes when volume is raised', () => {
    showRoom();
    renderBar();
    fireEvent.change(screen.getByRole('slider', { name: 'Volume' }), { target: { value: '0.3' } });
    fireEvent.change(screen.getByRole('slider', { name: 'Volume' }), { target: { value: '0' } });
    expect(roomPlayback.getVolume()).toEqual({ volume: 0, muted: true });
    fireEvent.click(screen.getByRole('button', { name: 'Unmute' }));
    expect(roomPlayback.getVolume()).toEqual({ volume: 0.3, muted: false });
    fireEvent.click(screen.getByRole('button', { name: 'Mute' }));
    fireEvent.change(screen.getByRole('slider', { name: 'Volume' }), { target: { value: '0.6' } });
    expect(roomPlayback.getVolume()).toEqual({ volume: 0.6, muted: false });
  });

  it('shows the device volume fallback when the browser cannot set media volume', () => {
    vi.spyOn(HTMLMediaElement.prototype, 'volume', 'get').mockReturnValue(1);
    showRoom();
    renderBar();
    expect(screen.queryByRole('slider', { name: 'Volume' })).not.toBeInTheDocument();
    expect(screen.getByText('Use device volume buttons')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Mute' }));
    expect(roomPlayback.getVolume().muted).toBe(true);
  });

  it('lets you leave the room from another page', async () => {
    const leave = vi.spyOn(roomsApi, 'leave').mockResolvedValue(undefined);
    roomPlayback.listen({ roomId: '3', roomName: 'Friday Night', song: null });
    showRoom();
    renderBar();

    const button = screen.getByRole('button', { name: 'Leave room' });
    expect(button).toHaveClass('player-icon-button');
    expect(button).toHaveAttribute('data-tooltip', 'Leave room');
    expect(button.textContent).toBe('');
    expect(button.querySelector('svg')).toBeInTheDocument();
    fireEvent.click(button);
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleName('Leaving room');
    expect(leave).toHaveBeenCalledWith('3');
    await waitFor(() => expect(screen.getByText('Nothing playing yet')).toBeInTheDocument());
    expect(roomPlayback.getSession()).toBeNull();
  });

  it('says so when leaving fails', async () => {
    vi.spyOn(roomsApi, 'leave').mockRejectedValue(new Error('offline'));
    showRoom();
    renderBar();
    fireEvent.click(screen.getByRole('button', { name: 'Leave room' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Could not leave the room');
    expect(screen.getByText('Midnight')).toBeInTheDocument();
  });

  it('on the room page, the page has the Leave button', () => {
    const close = roomPlayback.openPage('3');
    showRoom();
    renderBar();
    expect(screen.queryByRole('button', { name: 'Leave room' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Friday Night' })).not.toBeInTheDocument();
    act(close);
  });

  it('goes back to the normal player when you leave the room', () => {
    roomPlayback.listen({ roomId: '3', roomName: 'Friday Night', song: null });
    showRoom();
    renderBar();
    act(() => roomPlayback.stopListening('3'));
    expect(screen.queryByText('Midnight')).not.toBeInTheDocument();
    expect(screen.getByText('Nothing playing yet')).toBeInTheDocument();
  });

  it("is not stopped by another room's page", () => {
    roomPlayback.listen({ roomId: '3', roomName: 'Friday Night', song: null });
    roomPlayback.stopListening('9');
    roomPlayback.clear('9');
    expect(roomPlayback.getSession()?.roomId).toBe('3');
  });
});


it('expands room mode on a phone without exposing host transport controls', () => {
  vi.stubGlobal('innerWidth', 360);
  act(() => roomPlayback.set({
    roomId: '3', roomName: 'Friday Night', song: midnight.song,
    playing: true, position: 65, duration: 200, status: 'connected', state: midnight,
  }));
  render(
    <MemoryRouter>
      <PlayerContext.Provider value={player()}>
        <PlayerBar />
      </PlayerContext.Provider>
    </MemoryRouter>,
  );

  expect(screen.getByRole('button', { name: 'Mute' })).toBeInTheDocument();
  expect(screen.queryByRole('slider', { name: 'Volume' })).not.toBeInTheDocument();
  expect(screen.getByRole('progressbar', { name: 'Playback progress' })).toBeInTheDocument();
  fireEvent.click(screen.getByRole('button', { name: 'Mute' }));
  expect(roomPlayback.getVolume().muted).toBe(true);
  fireEvent.click(screen.getByRole('button', { name: 'Unmute' }));
  expect(roomPlayback.getVolume().muted).toBe(false);
  fireEvent.click(screen.getByRole('button', { name: 'Open full-screen player' }));
  expect(screen.getByRole('dialog', { name: 'Full-screen music player' })).toBeInTheDocument();
  expect(screen.getByText('Room is playing')).toBeInTheDocument();
  expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
  expect(screen.queryByRole('slider', { name: 'Playback position' })).not.toBeInTheDocument();
  fireEvent.change(screen.getByRole('slider', { name: 'Volume' }), { target: { value: '0.5' } });
  expect(roomPlayback.getVolume().volume).toBe(0.5);
  fireEvent.click(screen.getByRole('button', { name: 'Minimize player' }));
  expect(roomPlayback.get()?.playing).toBe(true);
});
