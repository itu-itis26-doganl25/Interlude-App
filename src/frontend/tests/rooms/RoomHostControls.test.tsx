// Host playback controls (WBS-11.2, FR-34): the commands they send, and the
// automatic "next song" when one ends.

import { act, fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { RoomHostControls } from '../../src/features/rooms/RoomHostControls';
import { RoomNowPlaying } from '../../src/features/rooms/RoomNowPlaying';
import { songEnded } from '../../src/features/rooms/roomMediaConnection';
import type { RoomMediaState } from '../../src/features/rooms/roomMediaConnection';
import { useRoomMedia } from '../../src/features/rooms/useRoomMedia';

vi.mock('../../src/features/rooms/useRoomMedia', () => ({ useRoomMedia: vi.fn() }));

const song = { id: 4, title: 'Midnight' };
const playing: RoomMediaState = {
  playing: true, position: 65, duration: 200, song, targetMs: 300,
};

const onCommand = vi.fn(() => true);
const searchSongs = vi.fn(async () => [{ id: 9, title: 'Dawn' }]);

function controls(props: Partial<Parameters<typeof RoomHostControls>[0]> = {}) {
  return (
    <RoomHostControls
      state={playing}
      song={song}
      queueLength={0}
      connected
      onCommand={onCommand}
      searchSongs={searchSongs}
      {...props}
    />
  );
}

beforeEach(() => {
  onCommand.mockReset();
  onCommand.mockReturnValue(true);
  searchSongs.mockClear();
});

describe('RoomHostControls', () => {
  it('pauses a playing song and plays a paused one', () => {
    const { rerender } = render(controls());
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(onCommand).toHaveBeenLastCalledWith('playback.pause', {});

    rerender(controls({ state: { ...playing, playing: false } }));
    fireEvent.click(screen.getByRole('button', { name: 'Play' }));
    expect(onCommand).toHaveBeenLastCalledWith('playback.play', {});
  });

  it('seeks when the host lets go of the seek bar', () => {
    render(controls());
    const seek = screen.getByRole('slider', { name: 'Seek' });
    expect(seek).toHaveValue('65');

    fireEvent.change(seek, { target: { value: '120' } });
    expect(onCommand).not.toHaveBeenCalled();
    fireEvent.pointerUp(seek);
    expect(onCommand).toHaveBeenCalledWith('playback.seek', { position: 120 });
  });

  it('plays the next queued song on request', () => {
    const { rerender } = render(controls());
    expect(screen.getByRole('button', { name: 'Play next' })).toBeDisabled();

    rerender(controls({ queueLength: 2 }));
    fireEvent.click(screen.getByRole('button', { name: 'Play next' }));
    expect(onCommand).toHaveBeenCalledWith('playback.next', {});
  });

  it('searches for a song and loads it', async () => {
    render(controls());
    fireEvent.click(screen.getByRole('button', { name: 'Play a song' }));
    fireEvent.change(screen.getByLabelText('Search songs to play'), { target: { value: 'da' } });
    fireEvent.click(screen.getByRole('button', { name: 'Search' }));

    fireEvent.click(await screen.findByRole('button', { name: 'Play Dawn' }));
    expect(searchSongs).toHaveBeenCalledWith('da');
    expect(onCommand).toHaveBeenCalledWith('playback.load', { song_id: 9 });
    expect(screen.queryByLabelText('Search songs to play')).not.toBeInTheDocument();
  });

  it('cannot play or pause before a song is chosen', () => {
    render(controls({ state: null, song: null }));
    expect(screen.getByRole('button', { name: 'Play' })).toBeDisabled();
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
  });

  it('disables the controls while the room socket is down', () => {
    render(controls({ connected: false, queueLength: 1 }));
    expect(screen.getByRole('button', { name: 'Pause' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Play next' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Play a song' })).toBeDisabled();
  });

  it('says so when a command could not be sent', () => {
    onCommand.mockReturnValue(false);
    render(controls());
    fireEvent.click(screen.getByRole('button', { name: 'Pause' }));
    expect(screen.getByRole('alert')).toHaveTextContent('Not connected to the room');
  });

  it('plays the next queued song when the current one ends', () => {
    const nearEnd = { ...playing, position: 199.5 };
    const { rerender } = render(controls({ state: nearEnd, queueLength: 1 }));
    act(() => {
      rerender(controls({ state: { ...nearEnd, playing: false, position: 0 }, queueLength: 1 }));
    });
    expect(onCommand).toHaveBeenCalledWith('playback.next');
  });

  it('does not move on when the queue is empty or the host paused', () => {
    const nearEnd = { ...playing, position: 199.5 };
    const { rerender } = render(controls({ state: nearEnd }));
    rerender(controls({ state: { ...nearEnd, playing: false, position: 0 } }));

    rerender(controls({ state: playing, queueLength: 1 }));
    rerender(controls({ state: { ...playing, playing: false }, queueLength: 1 }));
    expect(onCommand).not.toHaveBeenCalled();
  });
});

describe('songEnded', () => {
  const end = { ...playing, playing: false, position: 0 };

  it('is true when the song stopped at its end', () => {
    expect(songEnded({ ...playing, position: 199 }, end)).toBe(true);
  });

  it('is false for a pause, a seek back to the start, or the first report', () => {
    expect(songEnded(playing, { ...playing, playing: false })).toBe(false);
    expect(songEnded(playing, end)).toBe(false);
    expect(songEnded(null, end)).toBe(false);
    expect(songEnded({ ...playing, position: 199, duration: 0 }, end)).toBe(false);
  });
});

describe('RoomNowPlaying for the host', () => {
  it('shows the controls to the host only', () => {
    vi.mocked(useRoomMedia).mockReturnValue({
      status: 'connected', state: playing, blocked: false, startAudio: vi.fn(),
    });
    const host = { queueLength: 0, connected: true, onCommand, searchSongs };

    const { rerender } = render(
      <RoomNowPlaying roomId="3" enabled fallbackSong={null} host={host} />,
    );
    expect(screen.getByRole('slider', { name: 'Seek' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Song progress')).not.toBeInTheDocument();

    rerender(<RoomNowPlaying roomId="3" enabled fallbackSong={null} />);
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Song progress')).toBeInTheDocument();
  });
});
