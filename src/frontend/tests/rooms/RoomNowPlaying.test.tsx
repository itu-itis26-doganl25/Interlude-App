// Now playing panel with room audio (#101).

import {
  render as rtlRender,
  screen,
} from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RoomNowPlaying } from '../../src/features/rooms/RoomNowPlaying';
import { useRoomMedia } from '../../src/features/rooms/useRoomMedia';

// People and songs are links now, so everything renders inside a router.
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

vi.mock('../../src/features/rooms/useRoomMedia', () => ({ useRoomMedia: vi.fn() }));

const startAudio = vi.fn();

function media(overrides: Partial<ReturnType<typeof useRoomMedia>> = {}) {
  vi.mocked(useRoomMedia).mockReturnValue({
    status: 'connected',
    state: null,
    blocked: false,
    startAudio,
    ...overrides,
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
  startAudio.mockReset();
  media();
});

describe('RoomNowPlaying', () => {
  it('shows the song and its progress from the media server', () => {
    media({ state: playing });
    render(<RoomNowPlaying roomId="3" roomName="Friday" enabled fallbackSong={null} />);

    expect(useRoomMedia).toHaveBeenCalledWith({ roomId: '3', enabled: true });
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
    media({ status: 'idle' });
    render(<RoomNowPlaying roomId="3" roomName="Friday" enabled={false} fallbackSong={{ id: 4, title: 'Midnight' }} />);

    expect(useRoomMedia).toHaveBeenCalledWith({ roomId: '3', enabled: false });
    expect(screen.getByText('Midnight')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
  });
});
