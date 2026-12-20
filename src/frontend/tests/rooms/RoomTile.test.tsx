// Live room cards: the timestamp counts on from the latest playback data, not from page load.

import { act, cleanup, render, screen } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Room, RoomNowPlaying } from '../../src/features/rooms/api';
import { RoomTile } from '../../src/features/rooms/RoomTile';

const base: Room = {
  id: 42,
  name: 'Late Night Sessions',
  host: { id: 1, username: 'host-user' },
  participant_count: 1,
  capacity: 10,
  current_song: { id: 12, title: 'Midnight' },
  is_private: false,
  auto_approve: true,
  invite_token: null,
  created_at: '2026-12-05T10:00:00Z',
};

function withPlayback(playing: Partial<RoomNowPlaying>, song = base.current_song): Room {
  return {
    ...base,
    current_song: song,
    now_playing: {
      cover: null, artist: 'night-artist', duration_seconds: 300,
      position_seconds: 0, is_playing: true, ...playing,
    },
  };
}

const inRouter = (element: ReactElement) => <MemoryRouter>{element}</MemoryRouter>;
const tick = (seconds: number) => act(() => { vi.advanceTimersByTime(seconds * 1000); });

beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe('Live room card timestamp', () => {
  it('counts on while the room plays', () => {
    render(inRouter(<RoomTile room={withPlayback({ position_seconds: 10 })} />));
    expect(screen.getByText('0:10 / 5:00')).toBeInTheDocument();
    tick(5);
    expect(screen.getByText('0:15 / 5:00')).toBeInTheDocument();
  });

  it('starts again from the new position when the playback data changes', () => {
    const { rerender } = render(inRouter(<RoomTile room={withPlayback({ position_seconds: 10 })} />));
    tick(30);
    expect(screen.getByText('0:40 / 5:00')).toBeInTheDocument();

    // The list refreshes: the host seeked back to 0:05.
    rerender(inRouter(<RoomTile room={withPlayback({ position_seconds: 5 })} />));
    expect(screen.getByText('0:05 / 5:00')).toBeInTheDocument();
    tick(2);
    expect(screen.getByText('0:07 / 5:00')).toBeInTheDocument();
  });

  it('starts from zero for a new song, and holds still once paused', () => {
    const { rerender } = render(inRouter(<RoomTile room={withPlayback({ position_seconds: 100 })} />));
    tick(20);

    rerender(inRouter(<RoomTile room={withPlayback({ position_seconds: 0, duration_seconds: 200 }, { id: 13, title: 'Dawn' })} />));
    expect(screen.getByText('0:00 / 3:20')).toBeInTheDocument();
    tick(3);
    expect(screen.getByText('0:03 / 3:20')).toBeInTheDocument();

    rerender(inRouter(<RoomTile room={withPlayback({ position_seconds: 3, duration_seconds: 200, is_playing: false }, { id: 13, title: 'Dawn' })} />));
    tick(10);
    expect(screen.getByText('0:03 / 3:20')).toBeInTheDocument();
  });
});
