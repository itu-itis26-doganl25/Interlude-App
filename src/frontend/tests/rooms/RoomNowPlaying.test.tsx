// Now playing panel with room audio (#101).

import {
  render as rtlRender,
  screen,
} from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { RoomNowPlaying } from '../../src/features/rooms/RoomNowPlaying';
import type { RoomMediaState } from '../../src/features/rooms/roomMediaConnection';
import { roomPlayback } from '../../src/features/rooms/roomPlayback';
import type { RoomMediaStatus } from '../../src/features/rooms/useRoomMedia';

// People and songs are links now, so everything renders inside a router.
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

/** What RoomListening heard (the media hook runs there now, see RoomListening.tsx). */
function media(overrides: { status?: RoomMediaStatus; state?: RoomMediaState | null } = {}) {
  const state = overrides.state === undefined ? null : overrides.state;
  roomPlayback.set({
    roomId: '3',
    roomName: 'Friday',
    song: state?.song ?? null,
    playing: state?.playing ?? false,
    position: state?.position ?? 0,
    duration: state?.duration ?? 0,
    status: overrides.status ?? 'connected',
    state,
  });
}

const playing = {
  playing: true,
  position: 65,
  duration: 200,
  song: { id: 4, title: 'Midnight' },
  targetMs: 300,
};

beforeEach(() => {
  roomPlayback.set(null);
});

afterEach(() => {
  roomPlayback.stopListening();
  roomPlayback.set(null);
});

describe('RoomNowPlaying', () => {
  it('shows the song and its progress from the media server', () => {
    media({ state: playing });
    render(<RoomNowPlaying roomId="3" roomName="Friday" enabled fallbackSong={null} />);

    expect(roomPlayback.getSession()).toEqual({ roomId: '3', roomName: 'Friday', song: null });
    expect(screen.getByText('Midnight')).toBeInTheDocument();
    expect(screen.getByText('1:05')).toBeInTheDocument();
    expect(screen.getByText('3:20')).toBeInTheDocument();
    expect(screen.getByLabelText('Song progress')).toHaveAttribute('value', '65');
    expect(screen.queryByText('Paused')).not.toBeInTheDocument();
  });

  it('marks a paused song', () => {
    media({ state: { ...playing, playing: false } });
    render(<RoomNowPlaying roomId="3" roomName="Friday" enabled fallbackSong={null} />);
    expect(screen.getByText('Paused')).toBeInTheDocument();
  });

  it("shows Django's song until the media server reports one", () => {
    media({ status: 'connecting' });
    render(<RoomNowPlaying roomId="3" roomName="Friday" enabled fallbackSong={{ id: 4, title: 'Midnight' }} />);

    expect(screen.getByText('Midnight')).toBeInTheDocument();
    expect(screen.queryByLabelText('Song progress')).not.toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Connecting to room audio...');
  });

  it('shows when nothing is playing', () => {
    media({ state: { ...playing, song: null } });
    render(<RoomNowPlaying roomId="3" roomName="Friday" enabled fallbackSong={null} />);
    expect(screen.getByText('No track playing')).toBeInTheDocument();
    expect(screen.queryByLabelText('Song progress')).not.toBeInTheDocument();
  });

  it('says when room audio is unavailable', () => {
    media({ status: 'unavailable' });
    render(<RoomNowPlaying roomId="3" roomName="Friday" enabled fallbackSong={null} />);
    expect(screen.getByRole('status')).toHaveTextContent('Room audio is not available right now.');
  });

  it('only shows the title to people outside the room', () => {
    render(<RoomNowPlaying roomId="3" roomName="Friday" enabled={false} fallbackSong={{ id: 4, title: 'Midnight' }} />);

    expect(roomPlayback.getSession()).toBeNull();
    expect(screen.getByText('Midnight')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });

  it("ignores another room's audio", () => {
    roomPlayback.set({
      roomId: '9', roomName: 'Other', song: { id: 5, title: 'Elsewhere' },
      playing: true, position: 5, duration: 100, status: 'connected', state: null,
    });
    render(<RoomNowPlaying roomId="3" roomName="Friday" enabled fallbackSong={null} />);
    expect(screen.getByText('No track playing')).toBeInTheDocument();
    expect(screen.queryByText('Elsewhere')).not.toBeInTheDocument();
  });

  it('tells the app which room page is open', () => {
    const { unmount } = render(
      <RoomNowPlaying roomId="3" roomName="Friday" enabled fallbackSong={null} />,
    );
    expect(roomPlayback.getPageRoomId()).toBe('3');
    unmount();
    expect(roomPlayback.getPageRoomId()).toBeNull();
    // Leaving the page does not stop the room audio.
    expect(roomPlayback.getSession()?.roomId).toBe('3');
  });
});
