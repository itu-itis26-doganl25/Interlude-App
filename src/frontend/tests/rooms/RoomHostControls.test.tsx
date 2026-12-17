// Host playback controls (WBS-11.2, FR-34): the commands they send, and the
// automatic "next song" when one ends.

import {
  act,
  fireEvent,
  render as rtlRender,
  screen,
} from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { catalogueApi } from '../../src/features/catalogue/api';
import type { Page, Song } from '../../src/features/catalogue/api';
import { RoomHostControls } from '../../src/features/rooms/RoomHostControls';
import { RoomNowPlaying } from '../../src/features/rooms/RoomNowPlaying';
import { songEnded } from '../../src/features/rooms/roomMediaConnection';
import type { RoomMediaState } from '../../src/features/rooms/roomMediaConnection';
import { roomPlayback } from '../../src/features/rooms/roomPlayback';

// People and songs are links now, so everything renders inside a router.
const render = (ui: ReactElement) => rtlRender(ui, { wrapper: MemoryRouter });

const song = { id: 4, title: 'Midnight' };
const playing: RoomMediaState = {
  playing: true, position: 65, duration: 200, song, targetMs: 300,
};

const onCommand = vi.fn(() => true);

function catalogueSong(id: number, title: string, isPublished = true): Song {
  return {
    id, title, artist: { id: 2, username: 'Slowdive' }, album: null, album_title: null,
    track_number: null, genres: [], cover: null, duration_seconds: 245,
    is_published: isPublished, like_count: 0, is_liked: false, created_at: '2026-12-01T00:00:00Z',
  };
}

function page(results: Song[]): Page<Song> {
  return { count: results.length, next: null, previous: null, results };
}

function controls(props: Partial<Parameters<typeof RoomHostControls>[0]> = {}) {
  return (
    <RoomHostControls
      state={playing}
      song={song}
      queueLength={0}
      connected
      onCommand={onCommand}
      {...props}
    />
  );
}

beforeEach(() => {
  onCommand.mockReset();
  onCommand.mockReturnValue(true);
  vi.spyOn(catalogueApi, 'songs').mockResolvedValue(
    page([catalogueSong(9, 'Dawn'), catalogueSong(10, 'Draft', false)]),
  );
});

afterEach(() => {
  vi.restoreAllMocks();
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

  it('searches for a song as you type and loads it', async () => {
    render(controls());
    fireEvent.click(screen.getByRole('button', { name: 'Play a song' }));
    fireEvent.change(screen.getByLabelText('Search songs to play'), { target: { value: 'da' } });

    fireEvent.click(await screen.findByRole('button', { name: 'Play Dawn' }));
    expect(catalogueApi.songs).toHaveBeenCalledWith({ search: 'da', pageSize: 8 });
    expect(screen.queryByRole('button', { name: 'Play Draft' })).not.toBeInTheDocument();
    expect(onCommand).toHaveBeenCalledWith('playback.load', { song_id: 9 });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('opens the song search as a popup that × or Escape closes', () => {
    render(controls());
    fireEvent.click(screen.getByRole('button', { name: 'Play a song' }));
    expect(screen.getByRole('dialog', { name: 'Play a song' })).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Play a song' }));
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('says when no songs match', async () => {
    vi.mocked(catalogueApi.songs).mockResolvedValue(page([]));
    render(controls());
    fireEvent.click(screen.getByRole('button', { name: 'Play a song' }));
    fireEvent.change(screen.getByLabelText('Search songs to play'), { target: { value: 'zzz' } });
    expect(await screen.findByText('No songs match “zzz”.')).toBeInTheDocument();
  });

  it('keeps the popup open when the song could not be sent', async () => {
    render(controls());
    fireEvent.click(screen.getByRole('button', { name: 'Play a song' }));
    fireEvent.change(screen.getByLabelText('Search songs to play'), { target: { value: 'da' } });
    const play = await screen.findByRole('button', { name: 'Play Dawn' });
    onCommand.mockReturnValue(false);
    fireEvent.click(play);
    expect(screen.getByRole('dialog')).toHaveTextContent('Not connected to the room');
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

  it('leaves moving on to the host when it is a co-host\'s page', () => {
    const nearEnd = { ...playing, position: 199.5 };
    const { rerender } = render(controls({ state: nearEnd, queueLength: 1, autoAdvance: false }));
    rerender(controls({
      state: { ...nearEnd, playing: false, position: 0 }, queueLength: 1, autoAdvance: false,
    }));
    expect(onCommand).not.toHaveBeenCalled();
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
    // What RoomListening (app layout) heard from the media server.
    roomPlayback.set({
      roomId: '3', roomName: 'Friday', song, playing: true, position: 65, duration: 200,
      status: 'connected', state: playing,
    });
    const host = { queueLength: 0, connected: true, onCommand };

    const { rerender } = render(
      <RoomNowPlaying roomId="3" roomName="Friday" enabled fallbackSong={null} host={host} />,
    );
    expect(screen.getByRole('slider', { name: 'Seek' })).toBeInTheDocument();
    expect(screen.queryByLabelText('Song progress')).not.toBeInTheDocument();

    rerender(<RoomNowPlaying roomId="3" roomName="Friday" enabled fallbackSong={null} />);
    expect(screen.queryByRole('slider')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
    expect(screen.getByLabelText('Song progress')).toBeInTheDocument();
  });
  afterEach(() => {
    roomPlayback.stopListening();
    roomPlayback.set(null);
  });
});
