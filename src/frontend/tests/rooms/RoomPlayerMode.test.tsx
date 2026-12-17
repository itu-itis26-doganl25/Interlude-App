// Player room mode (WBS-8.2, WBS-11.2): in a room the player bar follows the
// room's song with only the volume under your control, and goes back to
// normal when you leave.

import {
  act,
  fireEvent,
  render as rtlRender,
  screen,
} from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PlayerContext } from '../../src/features/player/PlayerContext';
import type { PlayerContextValue } from '../../src/features/player/PlayerContext';
import { PlayerControls } from '../../src/features/player/PlayerControls';
import { RoomNowPlaying } from '../../src/features/rooms/RoomNowPlaying';
import { roomPlayback } from '../../src/features/rooms/roomPlayback';
import { useRoomMedia } from '../../src/features/rooms/useRoomMedia';

// People and songs are links now, so everything renders inside a router.
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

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
    retry: vi.fn(),
    ...overrides,
  };
}

const roomState = {
  status: 'connected' as const,
  state: { playing: true, position: 65, duration: 200, song: { id: 4, title: 'Midnight' }, targetMs: 0 },
  blocked: false,
  startAudio: vi.fn(),
};

function resetStore() {
  roomPlayback.set(null);
  roomPlayback.setVolume(1);
}

beforeEach(() => {
  resetStore();
  vi.mocked(useRoomMedia).mockReturnValue(roomState);
});

afterEach(resetStore);

describe('Entering and leaving a room', () => {
  it("publishes the room's song while you are in the room, and clears it when you leave", () => {
    const { unmount } = render(
      <RoomNowPlaying roomId="3" roomName="Friday Night" enabled fallbackSong={null} />,
    );
    expect(roomPlayback.get()).toEqual({
      roomId: '3',
      roomName: 'Friday Night',
      song: { id: 4, title: 'Midnight' },
      playing: true,
      position: 65,
      duration: 200,
      status: 'connected',
    });

    unmount();
    expect(roomPlayback.get()).toBeNull();
  });

  it('does not enter room mode for people outside the room', () => {
    render(<RoomNowPlaying roomId="3" roomName="Friday Night" enabled={false} fallbackSong={null} />);
    expect(roomPlayback.get()).toBeNull();
  });

  it('pauses your own music while you are in the room', () => {
    const value = player({ status: 'playing' });
    render(
      <PlayerContext.Provider value={value}>
        <RoomNowPlaying roomId="3" roomName="Friday Night" enabled fallbackSong={null} />
      </PlayerContext.Provider>,
    );
    expect(value.pause).toHaveBeenCalled();
  });

  it('leaves your music alone outside a room', () => {
    const value = player({ status: 'playing' });
    render(
      <PlayerContext.Provider value={value}>
        <RoomNowPlaying roomId="3" roomName="Friday Night" enabled={false} fallbackSong={null} />
      </PlayerContext.Provider>,
    );
    expect(value.pause).not.toHaveBeenCalled();
  });
});

describe('Player bar in room mode', () => {
  function renderBar() {
    return render(
      <PlayerContext.Provider value={player()}>
        <PlayerControls />
      </PlayerContext.Provider>,
    );
  }

  it("shows the room's song and progress with only volume controls", () => {
    roomPlayback.set({
      roomId: '3', roomName: 'Friday Night', song: { id: 4, title: 'Midnight' },
      playing: true, position: 65, duration: 200, status: 'connected',
    });
    renderBar();

    expect(screen.getByText('Midnight')).toBeInTheDocument();
    expect(screen.getByText('Playing in Friday Night')).toBeInTheDocument();
    expect(screen.getByText('1:05')).toBeInTheDocument();
    expect(screen.getByLabelText('Room playback position')).toHaveAttribute('value', '65');
    expect(screen.queryByRole('button', { name: /^(Play|Pause|Next track|Previous track)$/ }))
      .not.toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'Playback position' })).not.toBeInTheDocument();
    expect(screen.getByRole('slider', { name: 'Volume' })).toBeInTheDocument();
  });

  it('says when the host paused', () => {
    roomPlayback.set({
      roomId: '3', roomName: 'Friday Night', song: { id: 4, title: 'Midnight' },
      playing: false, position: 65, duration: 200, status: 'connected',
    });
    renderBar();
    expect(screen.getByText('Paused by the host')).toBeInTheDocument();
  });

  it('changes and mutes your room volume', () => {
    roomPlayback.set({
      roomId: '3', roomName: 'Friday Night', song: null,
      playing: false, position: 0, duration: 0, status: 'connected',
    });
    renderBar();
    expect(screen.getByText('Waiting for the host')).toBeInTheDocument();

    fireEvent.change(screen.getByRole('slider', { name: 'Volume' }), { target: { value: '0.4' } });
    expect(roomPlayback.getVolume()).toEqual({ volume: 0.4, muted: false });

    fireEvent.click(screen.getByRole('button', { name: 'Mute' }));
    expect(roomPlayback.getVolume().muted).toBe(true);
    expect(screen.getByRole('button', { name: 'Unmute' })).toBeInTheDocument();
  });

  it('goes back to the normal player when you leave the room', () => {
    roomPlayback.set({
      roomId: '3', roomName: 'Friday Night', song: { id: 4, title: 'Midnight' },
      playing: true, position: 65, duration: 200, status: 'connected',
    });
    renderBar();
    act(() => roomPlayback.clear('3'));
    expect(screen.queryByText('Playing in Friday Night')).not.toBeInTheDocument();
    expect(screen.getByText('Nothing playing yet')).toBeInTheDocument();
  });

  it("is not cleared by another room's page", () => {
    roomPlayback.set({
      roomId: '3', roomName: 'Friday Night', song: null,
      playing: false, position: 0, duration: 0, status: 'connected',
    });
    roomPlayback.clear('9');
    expect(roomPlayback.get()?.roomId).toBe('3');
  });
});
