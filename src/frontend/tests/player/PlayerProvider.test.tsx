import {
  act,
  cleanup,
  fireEvent,
  render,
  renderHook,
  screen,
  waitFor,
} from '@testing-library/react';
import type { ReactNode } from 'react';
import { MemoryRouter } from 'react-router-dom';

import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from 'vitest';

import { PlayerProvider } from '../../src/features/player/PlayerProvider';
import { usePlayer } from '../../src/features/player/PlayerContext';
import {
  loadResumePoint,
  clearResumePoint,
  saveResumePoint,
} from '../../src/lib/analytics/playbackRecovery';

import { PlayerControls } from '../../src/features/player/PlayerControls';
import { PlayerBar } from '../../src/components/PlayerBar';
import { TrackActions } from '../../src/features/player/TrackActions';
import { catalogueApi } from '../../src/features/catalogue/api';
import { roomPlayback } from '../../src/features/rooms/roomPlayback';

import type {
  EventQueue,
  ListeningEventInput,
} from '../../src/lib/analytics/eventQueue';

import type {
  PlayerTrack,
  StreamResolver,
} from '../../src/features/player/types';

class MockAudio extends EventTarget {
  static instances: MockAudio[] = [];

  src = '';
  preload = '';
  currentTime = 0;
  duration = 180;
  volume = 1;
  muted = false;
  ended = false;
  error: { code: number } | null = null;

  constructor() {
    super();
    MockAudio.instances.push(this);
  }

  play = vi.fn(async () => {
    this.dispatchEvent(new Event('playing'));
  });

  pause = vi.fn(() => {
    this.dispatchEvent(new Event('pause'));
  });

  load = vi.fn();

  removeAttribute = vi.fn((attribute: string) => {
    if (attribute === 'src') this.src = '';
  });
}

const first: PlayerTrack = {
  id: 1,
  title: 'First track',
  artist: { id: 10, username: 'artist' },
  duration_seconds: 180,
};

const second: PlayerTrack = {
  ...first,
  id: 2,
  title: 'Second track',
};

const resolveStream = vi.fn<StreamResolver>(
  async (id) => `https://example.test/audio/${id}`,
);

function Wrapper({ children }: { children: ReactNode }) {
  return (
    // The bar's song and artist are links.
    <MemoryRouter>
      <PlayerProvider resolveStream={resolveStream}>
        {children}
      </PlayerProvider>
    </MemoryRouter>
  );
}

beforeEach(() => {
  MockAudio.instances = [];
  vi.stubGlobal('Audio', MockAudio);

  resolveStream.mockReset();
  resolveStream.mockImplementation(
    async (id) => `https://example.test/audio/${id}`,
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

async function startPlayer(
  tracks: PlayerTrack[] = [first, second],
  index = 0,
) {
  const hook = renderHook(() => usePlayer(), {
    wrapper: Wrapper,
  });

  act(() => hook.result.current.playTracks(tracks, index));

  await waitFor(() =>
    expect(hook.result.current.status).toBe('playing'),
  );

  return hook;
}

describe('PlayerProvider', () => {
  it('starts idle without requesting audio', () => {
    const { result } = renderHook(() => usePlayer(), {
      wrapper: Wrapper,
    });

    expect(result.current.track).toBeNull();
    expect(result.current.status).toBe('idle');
    expect(resolveStream).not.toHaveBeenCalled();
  });

  it('resolves a stream and starts playback', async () => {
    const { result } = await startPlayer();

    expect(result.current.track?.id).toBe(1);
    expect(resolveStream).toHaveBeenCalledWith(
      1, expect.any(AbortSignal),
    );

    expect(MockAudio.instances[0].src)
      .toBe('https://example.test/audio/1');
  });

  it('attaches the real audio element for browser media discovery and removes it on teardown', async () => {
    const audio = document.createElement('audio');
    vi.spyOn(audio, 'play').mockImplementation(async () => {
      audio.dispatchEvent(new Event('playing'));
    });
    vi.spyOn(audio, 'pause').mockImplementation(() => {});
    vi.spyOn(audio, 'load').mockImplementation(() => {});
    vi.stubGlobal('Audio', function () { return audio; });

    const { unmount } = await startPlayer([first]);
    expect(document.body.contains(audio)).toBe(true);
    expect(audio.hidden).toBe(true);
    unmount();
    expect(document.body.contains(audio)).toBe(false);
  });

  it('keeps the document title and artwork in sync without Media Session support', async () => {
    const originalTitle = document.title;
    const { unmount } = await startPlayer([{ ...first, cover: '/artwork.png' }]);
    expect(document.title).toBe(`${first.title} — ${first.artist.username}`);
    expect(document.head.querySelector('link[data-player-artwork]')).toHaveAttribute('href', new URL('/artwork.png', location.href).href);
    unmount();
    expect(document.title).toBe(originalTitle);
    expect(document.head.querySelector('link[data-player-artwork]')).toBeNull();
  });

  it('pauses and resumes the current track', async () => {
    const { result } = await startPlayer();

    act(() => result.current.pause());
    expect(result.current.status).toBe('paused');

    act(() => result.current.play());
    expect(result.current.status).toBe('playing');

    expect(resolveStream).toHaveBeenCalledTimes(1);
  });

  it('clamps seek position to the track duration', async () => {
    const { result } = await startPlayer();
    const audio = MockAudio.instances[0];

    act(() => result.current.seek(240));
    expect(audio.currentTime).toBe(180);

    act(() => result.current.seek(-10));
    expect(audio.currentTime).toBe(0);

    act(() => result.current.seek(45));
    expect(result.current.position).toBe(45);
  });

  it('updates playback progress from audio events', async () => {
    const { result } = await startPlayer();
    const audio = MockAudio.instances[0];

    act(() => {
      audio.currentTime = 60;
      audio.dispatchEvent(new Event('timeupdate'));
    });

    expect(result.current.position).toBe(60);
  });

  it('adjusts volume and mute', async () => {
    const { result } = await startPlayer();
    const audio = MockAudio.instances[0];

    act(() => result.current.setVolume(0.4));

    expect(audio.volume).toBe(0.4);
    expect(result.current.volume).toBe(0.4);

    act(() => result.current.toggleMute());
    expect(audio.muted).toBe(true);

    act(() => result.current.toggleMute());
    expect(audio.muted).toBe(false);
  });

  it('unmutes when volume is raised and restores the last audible level from zero', async () => {
    const { result } = await startPlayer();
    const audio = MockAudio.instances[0];
    act(() => result.current.toggleMute());
    act(() => result.current.setVolume(0.35));
    expect(audio.muted).toBe(false);
    expect(audio.volume).toBe(0.35);
    act(() => result.current.setVolume(0));
    expect(audio.muted).toBe(true);
    act(() => result.current.toggleMute());
    expect(audio.volume).toBe(0.35);
    expect(audio.muted).toBe(false);
  });

  it('moves between tracks and cleans up old audio', async () => {
    const { result } = await startPlayer();
    const previousAudio = MockAudio.instances[0];

    act(() => result.current.next());

    await waitFor(() =>
      expect(result.current.status).toBe('playing'),
    );

    expect(result.current.track?.id).toBe(2);
    expect(previousAudio.pause).toHaveBeenCalled();
    expect(previousAudio.src).toBe('');

    act(() => result.current.previous());

    await waitFor(() =>
      expect(result.current.status).toBe('playing'),
    );

    expect(result.current.track?.id).toBe(1);
  });

  it('advances automatically when a track ends', async () => {
    const { result } = await startPlayer();

    act(() =>
      MockAudio.instances[0].dispatchEvent(new Event('ended')),
    );

    await waitFor(() =>
      expect(result.current.track?.id).toBe(2),
    );
  });

  it('stops when the last track ends', async () => {
    const { result } = await startPlayer([first]);

    act(() =>
      MockAudio.instances[0].dispatchEvent(new Event('ended')),
    );

    expect(result.current.status).toBe('ended');
    expect(resolveStream).toHaveBeenCalledTimes(1);
  });

  it('preserves playback when an earlier queue entry is removed', async () => {
    const { result } = await startPlayer([first, second], 1);
    const audio = MockAudio.instances[0];

    act(() => result.current.seek(45));
    act(() => result.current.remove(0));

    expect(result.current.queue.index).toBe(0);
    expect(result.current.track?.id).toBe(2);
    expect(audio.currentTime).toBe(45);
    expect(resolveStream).toHaveBeenCalledTimes(1);
  });

  it('plays duplicate queue entries independently', async () => {
    const { result } = await startPlayer([first, first]);

    act(() => result.current.next());

    await waitFor(() =>
      expect(resolveStream).toHaveBeenCalledTimes(2),
    );

    expect(result.current.queue.index).toBe(1);
  });

  it('displays a stream resolution error and supports retry', async () => {
    resolveStream.mockRejectedValueOnce(
      new Error('Stream unavailable.'),
    );

    const { result } = renderHook(() => usePlayer(), {
      wrapper: Wrapper,
    });

    act(() => result.current.playTracks([first]));

    await waitFor(() =>
      expect(result.current.status).toBe('error'),
    );

    expect(result.current.error).toBe('Stream unavailable.');

    act(() => result.current.retry());

    await waitFor(() =>
      expect(result.current.status).toBe('playing'),
    );
  });

  it('cancels stream requests and cleans up on unmount', async () => {
    const { unmount } = await startPlayer();

    const signal = resolveStream.mock.calls[0][1];
    const audio = MockAudio.instances[0];

    unmount();

    expect(signal.aborted).toBe(true);
    expect(audio.pause).toHaveBeenCalled();
    expect(audio.src).toBe('');
  });
});

describe('Stream recovery', () => {
  it('requests a fresh stream and restores playback position', async () => {
    const { result } = await startPlayer();
    const audio = MockAudio.instances[0];

    act(() => {
      audio.currentTime = 42;
      audio.dispatchEvent(new Event('timeupdate'));
      audio.error = { code: 2 };
      audio.dispatchEvent(new Event('error'));
    });

    await waitFor(() => {
      expect(resolveStream).toHaveBeenCalledTimes(2);
      expect(result.current.status).toBe('playing');
    });

    expect(MockAudio.instances[1].currentTime).toBe(42);
    expect(result.current.position).toBe(42);
    expect(result.current.track?.id).toBe(1);
    expect(audio.pause).toHaveBeenCalled();
  });

  it('limits automatic recovery and allows manual retry', async () => {
    const { result } = await startPlayer();

    act(() => {
      result.current.seek(30);
      MockAudio.instances[0].dispatchEvent(new Event('error'));
    });

    await waitFor(() => {
      expect(resolveStream).toHaveBeenCalledTimes(2);
      expect(result.current.status).toBe('playing');
    });

    act(() => {
      MockAudio.instances[1].dispatchEvent(new Event('error'));
    });

    expect(result.current.status).toBe('error');
    expect(resolveStream).toHaveBeenCalledTimes(2);

    act(() => result.current.retry());

    await waitFor(() => {
      expect(resolveStream).toHaveBeenCalledTimes(3);
      expect(result.current.status).toBe('playing');
    });

    expect(MockAudio.instances[2].currentTime).toBe(30);
  });

  it('preserves paused playback during recovery', async () => {
    const { result } = await startPlayer();

    act(() => {
      result.current.seek(25);
      result.current.pause();

      MockAudio.instances[0].dispatchEvent(new Event('error'));
    });

    await waitFor(() => {
      expect(MockAudio.instances).toHaveLength(2);
      expect(result.current.status).toBe('paused');
    });

    expect(MockAudio.instances[1].currentTime).toBe(25);
    expect(MockAudio.instances[1].play).not.toHaveBeenCalled();
  });

  it('does not retry a decode error automatically', async () => {
    const { result } = await startPlayer();
    const audio = MockAudio.instances[0];

    act(() => {
      audio.error = { code: 3 };
      audio.dispatchEvent(new Event('error'));
    });

    expect(result.current.status).toBe('error');
    expect(resolveStream).toHaveBeenCalledTimes(1);
  });
});

describe('Player listening analytics', () => {
  function setupAnalyticsPlayer() {
    const analytics = {
      track: vi.fn<(event: ListeningEventInput) => Promise<void>>(async () => undefined),
      flush: vi.fn(async () => undefined),
      pending: vi.fn(() => []),
      start: vi.fn(() => vi.fn()),
    } satisfies EventQueue;

    function AnalyticsWrapper({ children }: { children: ReactNode }) {
      return (
        <PlayerProvider
          resolveStream={resolveStream}
          analytics={analytics}
        >
          {children}
        </PlayerProvider>
      );
    }

    const hook = renderHook(() => usePlayer(), {
      wrapper: AnalyticsWrapper,
    });

    return { ...hook, analytics };
  }

  it('tracks play only once across pause, resume and recovery', async () => {
    const { result, analytics } = setupAnalyticsPlayer();

    act(() => result.current.playTracks([first]));

    await waitFor(() =>
      expect(result.current.status).toBe('playing'),
    );

    act(() => result.current.pause());
    act(() => result.current.play());

    act(() => {
      MockAudio.instances[0].dispatchEvent(new Event('error'));
    });

    await waitFor(() => {
      expect(resolveStream).toHaveBeenCalledTimes(2);
      expect(result.current.status).toBe('playing');
    });

    expect(analytics.track).toHaveBeenCalledTimes(1);
    expect(analytics.track).toHaveBeenCalledWith({
      song: 1,
      event_type: 'play',
      position_seconds: 0,
    });
  });

  it('tracks skip and complete events for the correct songs', async () => {
    const { result, analytics } = setupAnalyticsPlayer();

    act(() => result.current.playTracks([first, second]));

    await waitFor(() =>
      expect(result.current.status).toBe('playing'),
    );

    act(() => result.current.seek(55));
    act(() => result.current.next());

    await waitFor(() => {
      expect(result.current.track?.id).toBe(2);
      expect(result.current.status).toBe('playing');
    });

    act(() => {
      const audio = MockAudio.instances[1];
      audio.currentTime = 180;
      audio.dispatchEvent(new Event('ended'));
    });

    expect(
      analytics.track.mock.calls.map(([event]) => event),
    ).toEqual([
      { song: 1, event_type: 'play', position_seconds: 0 },
      { song: 1, event_type: 'skip', position_seconds: 55 },
      { song: 2, event_type: 'play', position_seconds: 0 },
      { song: 2, event_type: 'complete', position_seconds: 180 },
    ]);
  });

  it('starts analytics and removes its listener on unmount', () => {
    const { analytics, unmount } = setupAnalyticsPlayer();

    expect(analytics.start).toHaveBeenCalledTimes(1);

    const cleanupAnalytics = analytics.start.mock.results[0].value;

    unmount();

    expect(cleanupAnalytics).toHaveBeenCalledTimes(1);
  });
});

describe('PlayerControls UI', () => {
  function PlayerHarness() {
    const player = usePlayer();

    return (
      <>
        <button
          onClick={() => player.playTracks([first, second])}
        >
          Start test queue
        </button>

        <PlayerControls />
      </>
    );
  }

  async function openPlayer() {
    render(
      <Wrapper>
        <PlayerHarness />
      </Wrapper>,
    );

    fireEvent.click(screen.getByRole('button', {
      name: 'Start test queue',
    }));

    await screen.findByRole('button', { name: 'Pause' });
  }

  it('renders the current track and toggles playback', async () => {
    await openPlayer();

    expect(screen.getAllByText('First track').length)
      .toBeGreaterThan(0);

    fireEvent.click(screen.getByRole('button', {
      name: 'Pause',
    }));

    fireEvent.click(screen.getByRole('button', {
      name: 'Play',
    }));

    expect(await screen.findByRole('button', {
      name: 'Pause',
    })).toBeInTheDocument();

    expect(screen.getByRole('button', {
      name: 'Add to playlist',
    })).toBeInTheDocument();
  });

  it('handles seek, volume and mute controls', async () => {
    await openPlayer();

    fireEvent.change(screen.getByRole('slider', {
      name: 'Playback position',
    }), {
      target: { value: '45' },
    });

    fireEvent.change(screen.getByRole('slider', {
      name: 'Volume',
    }), {
      target: { value: '0.5' },
    });

    expect(MockAudio.instances[0].currentTime).toBe(45);
    expect(MockAudio.instances[0].volume).toBe(0.5);

    fireEvent.click(screen.getByRole('button', {
      name: 'Mute',
    }));

    expect(MockAudio.instances[0].muted).toBe(true);

    fireEvent.click(screen.getByRole('button', {
      name: 'Unmute',
    }));

    expect(MockAudio.instances[0].muted).toBe(false);
  });

  it('removes queue entries and updates transport controls', async () => {
    await openPlayer();

    fireEvent.click(screen.getByRole('button', { name: 'Queue (2)' }));

    fireEvent.click(screen.getByLabelText(
      'Remove queue item 2',
    ));

    expect(screen.getByRole('button', { name: 'Queue (1)' })).toBeInTheDocument();

    expect(screen.getByRole('button', {
      name: 'Next track',
    })).toBeDisabled();

    expect(screen.getByRole('button', {
      name: 'Previous track',
    })).toBeDisabled();

    expect(resolveStream).toHaveBeenCalledTimes(1);
  });

  it('shows playback errors and retries through the UI', async () => {
    resolveStream.mockRejectedValueOnce(
      new Error('Stream unavailable.'),
    );

    render(
      <Wrapper>
        <PlayerHarness />
      </Wrapper>,
    );

    fireEvent.click(screen.getByRole('button', {
      name: 'Start test queue',
    }));

    expect(await screen.findByRole('alert'))
      .toHaveTextContent('Stream unavailable.');

    fireEvent.click(screen.getByRole('button', {
      name: 'Retry playback',
    }));

    expect(await screen.findByRole('button', {
      name: 'Pause',
    })).toBeInTheDocument();
  });
});

describe('The bar links to the song and the artist', () => {
  it('without stopping the music', async () => {
    render(<Wrapper><TrackActions track={first} /><PlayerControls /></Wrapper>);
    fireEvent.click(screen.getByRole('button', { name: 'Play First track' }));
    await screen.findByRole('button', { name: 'Pause' });

    const title = screen.getByRole('link', { name: 'First track' });
    expect(title).toHaveAttribute('href', '/tracks/1');
    expect(title).toHaveAttribute('title', 'First track');
    expect(screen.getByRole('link', { name: 'artist' })).toHaveAttribute('href', '/musicians/10');

    fireEvent.click(title);

    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(MockAudio.instances).toHaveLength(1);
    expect(MockAudio.instances[0].pause).not.toHaveBeenCalled();
  });
});

describe('Queue popup', () => {
  it('lists the playing song and what is next, not the songs already played', async () => {
    const songs = [1, 2, 3, 4, 5, 6].map((id) => ({ ...first, id, title: `Song ${id}` }));
    function Harness() {
      const player = usePlayer();
      return <button onClick={() => player.playTracks(songs, 4)}>Start</button>;
    }
    render(<Wrapper><Harness /><PlayerControls /></Wrapper>);
    fireEvent.click(screen.getByRole('button', { name: 'Start' }));
    fireEvent.click(await screen.findByRole('button', { name: 'Queue (2)' }));

    const popup = screen.getByRole('dialog', { name: 'Queue' });
    // Outside the bar, whose own blur would switch the popup's off.
    expect(popup.parentElement).toBe(document.body);
    expect([...popup.querySelectorAll('strong')].map((node) => node.textContent))
      .toEqual(['Song 5', 'Song 6']);
    expect(screen.getByText('2 songs')).toBeInTheDocument();
    expect(screen.queryByText('Earlier in the queue')).not.toBeInTheDocument();
    // They are still there to go back to.
    expect(screen.getByRole('button', { name: 'Previous track' })).toBeEnabled();

    // A press inside does not count as "outside"; Escape closes it.
    fireEvent.pointerDown(popup);
    expect(screen.getByRole('dialog', { name: 'Queue' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Queue' })).not.toBeInTheDocument();
  });
});

describe('"Added to queue" notice', () => {
  afterEach(() => vi.useRealTimers());

  it('shows once for about two seconds, and a new press starts the time over', () => {
    vi.useFakeTimers();
    render(<Wrapper><TrackActions track={first} /></Wrapper>);
    const add = screen.getByRole('button', { name: 'Add First track to queue' });
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    fireEvent.click(add);
    expect(screen.getByRole('status')).toHaveTextContent('Added to queue');

    act(() => vi.advanceTimersByTime(1500));
    fireEvent.click(add);
    act(() => vi.advanceTimersByTime(1500));
    expect(screen.getAllByRole('status')).toHaveLength(1);
    expect(screen.getByRole('status')).not.toHaveClass('player-queue-notice-leaving');

    act(() => vi.advanceTimersByTime(600));
    expect(screen.getByRole('status')).toHaveClass('player-queue-notice-leaving');
    act(() => vi.advanceTimersByTime(300));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });
});

describe('Shuffle while playing', () => {
  const songs = [1, 2, 3, 4, 5].map((id) => ({ ...first, id, title: `Song ${id}` }));
  const ids = (tracks: readonly PlayerTrack[]) => tracks.map((track) => track.id);

  it('shuffles only what is next and does not touch the playing song', async () => {
    const { result } = await startPlayer(songs, 2);
    act(() => result.current.setShuffle(true));

    const { queue } = result.current;
    expect(queue.index).toBe(2);
    expect(ids(queue.tracks.slice(0, 3))).toEqual([1, 2, 3]);
    expect(ids(queue.tracks.slice(3)).sort()).toEqual([4, 5]);
    expect(MockAudio.instances).toHaveLength(1);
    expect(MockAudio.instances[0].pause).not.toHaveBeenCalled();
  });

  it('adds one different song at the end on every step, and takes them out when turned off', async () => {
    const { result } = await startPlayer(songs, 0);
    act(() => result.current.setShuffle(true));
    expect(result.current.queue.tracks).toHaveLength(5);

    for (let step = 1; step <= 12; step += 1) {
      act(() => result.current.next());
      const { queue } = result.current;
      const waiting = ids(queue.tracks.slice(queue.index + 1));
      expect(queue.tracks).toHaveLength(5 + step);
      expect(waiting).toHaveLength(4);
      expect(new Set([...waiting, result.current.track!.id]).size).toBe(5); // all different
    }

    act(() => result.current.setShuffle(false));
    const { queue } = result.current;
    expect(queue.tracks).toHaveLength(queue.index + 1); // every original song was played
  });

  it('also adds a song when one ends by itself', async () => {
    const { result } = await startPlayer(songs, 0);
    act(() => result.current.setShuffle(true));
    act(() => {
      MockAudio.instances[0].dispatchEvent(new Event('ended'));
    });
    expect(result.current.queue.index).toBe(1);
    expect(result.current.queue.tracks).toHaveLength(6);
  });

  it('does not bring back a song you removed', async () => {
    const { result } = await startPlayer(songs, 0);
    act(() => result.current.setShuffle(true));
    const removed = result.current.queue.tracks[3].id;
    act(() => result.current.remove(3));
    for (let step = 0; step < 8; step += 1) act(() => result.current.next());

    expect(ids(result.current.queue.tracks)).not.toContain(removed);
  });

  it('adds nothing when nothing is next', async () => {
    const { result } = await startPlayer(songs, 4);
    act(() => result.current.setShuffle(true));
    expect(ids(result.current.queue.tracks)).toEqual([1, 2, 3, 4, 5]);
    act(() => result.current.next());
    expect(result.current.queue.index).toBe(4);
    expect(result.current.queue.tracks).toHaveLength(5);
  });

  it('puts the whole list in "Next up" when it starts from the middle with shuffle on', async () => {
    const { result } = await startPlayer(songs, 0);
    act(() => result.current.setShuffle(true));
    act(() => result.current.playTracks(songs, 3));

    expect(result.current.queue.index).toBe(0);
    expect(result.current.track?.id).toBe(4);
    expect(ids(result.current.queue.tracks).sort()).toEqual([1, 2, 3, 4, 5]);

    act(() => result.current.setShuffle(false));
    expect(ids(result.current.queue.tracks)).toEqual([4, 5, 1, 2, 3]);
  });
});

describe('Persistent playback state', () => {
  const userId = 'player-recovery-test';

  function RecoveryWrapper({ children }: { children: ReactNode }) {
    return (
      <PlayerProvider
        resolveStream={resolveStream}
        userId={userId}
      >
        {children}
      </PlayerProvider>
    );
  }

  beforeEach(() => {
    clearResumePoint(userId);
  });

  afterEach(() => {
    clearResumePoint(userId);
  });

  it('persists the current track, position and queue', async () => {
    const { result } = renderHook(() => usePlayer(), {
      wrapper: RecoveryWrapper,
    });

    act(() => result.current.playTracks([first, second, first]));

    await waitFor(() =>
      expect(result.current.status).toBe('playing'),
    );

    act(() => result.current.seek(47.5));
    act(() => result.current.pause());

    expect(loadResumePoint(userId)).toMatchObject({
      song: 1,
      position_seconds: 47,
      queue: [1, 2, 1],
      queue_index: 0,
    });
  });

  it('updates the saved state when the track changes', async () => {
    const { result } = renderHook(() => usePlayer(), {
      wrapper: RecoveryWrapper,
    });

    act(() => result.current.playTracks([first, second]));

    await waitFor(() =>
      expect(result.current.status).toBe('playing'),
    );

    act(() => result.current.next());

    await waitFor(() =>
      expect(loadResumePoint(userId)).toMatchObject({
        song: 2,
        position_seconds: 0,
        queue_index: 1,
      }),
    );
  });

  it('clears the resume point when the queue finishes', async () => {
    const { result } = renderHook(() => usePlayer(), {
      wrapper: RecoveryWrapper,
    });

    act(() => result.current.playTracks([first]));

    await waitFor(() =>
      expect(result.current.status).toBe('playing'),
    );

    expect(loadResumePoint(userId)).not.toBeNull();

    act(() =>
      MockAudio.instances[0].dispatchEvent(new Event('ended')),
    );

    expect(loadResumePoint(userId)).toBeNull();
  });

  it('preserves the saved state after unmounting', async () => {
    const { result, unmount } = renderHook(() => usePlayer(), {
      wrapper: RecoveryWrapper,
    });

    act(() => result.current.playTracks([first]));

    await waitFor(() =>
      expect(result.current.status).toBe('playing'),
    );

    act(() => result.current.seek(60));

    unmount();

    expect(loadResumePoint(userId)).toMatchObject({
      song: 1,
      position_seconds: 60,
    });
  });
});

describe('Catalogue track actions', () => {
  it('starts playback and appends tracks without interruption', async () => {
    render(
      <Wrapper>
        <TrackActions track={first} />
        <TrackActions track={second} />
        <PlayerControls />
      </Wrapper>,
    );

    fireEvent.click(screen.getByRole('button', {
      name: 'Play First track',
    }));

    await screen.findByRole('button', { name: 'Pause' });

    fireEvent.click(screen.getByRole('button', {
      name: 'Add Second track to queue',
    }));

    expect(screen.getByRole('button', { name: 'Queue (2)' })).toBeInTheDocument();
    expect(resolveStream).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', {
      name: 'Next track',
    }));

    await waitFor(() =>
      expect(resolveStream).toHaveBeenCalledWith(
        2,
        expect.any(AbortSignal),
      ),
    );
  });

  it('disables actions for unavailable tracks', () => {
    render(
      <Wrapper>
        <TrackActions track={first} disabled />
      </Wrapper>,
    );

    expect(screen.getByRole('button', {
      name: 'Play First track',
    })).toBeDisabled();

    expect(screen.getByRole('button', {
      name: 'Add First track to queue',
    })).toBeDisabled();

    expect(screen.getByRole('button', {
      name: 'Add to playlist',
    })).toBeDisabled();

    expect(resolveStream).not.toHaveBeenCalled();
  });
});

describe('Mobile full-screen player', () => {
  function MobileHarness() {
    const player = usePlayer();
    return (
      <div className="app-shell">
        <div className="workspace">
          <main className="main-content">
            <button onClick={() => player.playTracks([
              { ...first, is_liked: false }, { ...second, is_liked: false },
            ])}>Start music</button>
          </main>
          <PlayerBar />
        </div>
      </div>
    );
  }

  it('expands and minimizes the same audio session, without affecting its controls', async () => {
    vi.stubGlobal('innerWidth', 360);
    render(<Wrapper><MobileHarness /></Wrapper>);
    fireEvent.click(screen.getByRole('button', { name: 'Start music' }));
    await screen.findByRole('button', { name: 'Pause' });
    const progress = screen.getByRole('progressbar', { name: 'Playback progress' });
    expect(progress).toBeInTheDocument();
    expect(progress.parentElement?.lastElementChild).toBe(progress);
    const miniRow = progress.previousElementSibling!;
    expect(miniRow).toHaveClass('player-mini-row');
    expect(Array.from(miniRow.querySelectorAll('button')).map((button) => button.getAttribute('aria-label'))).toEqual([
      'Open full-screen player', 'Like First track', 'Pause', 'Next track',
    ]);
    expect(screen.getByRole('button', { name: 'Open full-screen player' }).querySelector(':scope > svg')).toBeNull();
    expect(screen.queryByText('0:00')).not.toBeInTheDocument();
    expect(screen.queryByText('3:00')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Shuffle' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Queue (2)' })).not.toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'Volume' })).not.toBeInTheDocument();
    expect(screen.queryByRole('slider', { name: 'Playback position' })).not.toBeInTheDocument();

    const audio = MockAudio.instances[0];
    const previousLoads = resolveStream.mock.calls.length;
    fireEvent.click(screen.getByRole('button', { name: 'Open full-screen player' }));
    expect(screen.getByRole('dialog', { name: 'Full-screen music player' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Minimize player' })).toHaveFocus();
    const pause = screen.getByRole('button', { name: 'Pause' });
    expect(pause).toBeInTheDocument();
    expect(pause).not.toHaveAttribute('data-tooltip');
    const transport = pause.closest('.player-transport-buttons')!;
    expect(Array.from(transport.querySelectorAll('button')).map((button) => button.getAttribute('aria-label'))).toEqual([
      'Shuffle', 'Previous track', 'Pause', 'Next track', 'Repeat queue',
    ]);
    fireEvent.click(pause);
    const playButton = screen.getByRole('button', { name: 'Play' });
    expect(playButton).not.toHaveAttribute('data-tooltip');
    fireEvent.click(playButton);
    fireEvent.change(screen.getByRole('slider', { name: 'Playback position' }), { target: { value: '45' } });
    expect(audio.currentTime).toBe(45);

    fireEvent.click(screen.getByRole('button', { name: 'Queue (2)' }));
    expect(screen.getByRole('dialog', { name: 'Queue' })).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: 'Queue' })).not.toBeInTheDocument();
    expect(screen.getByRole('dialog', { name: 'Full-screen music player' })).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Minimize player' }));
    expect(screen.getByRole('region', { name: 'Music player' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open full-screen player' })).toHaveFocus();
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(screen.getByRole('progressbar', { name: 'Playback progress' })).toHaveAttribute('value', '45');
    expect(screen.queryByRole('button', { name: 'Shuffle' })).not.toBeInTheDocument();
    expect(MockAudio.instances).toHaveLength(1);
    expect(audio.currentTime).toBe(45);
    expect(resolveStream.mock.calls).toHaveLength(previousLoads);
    expect(audio.pause).toHaveBeenCalledTimes(1);
  });

  it('likes a song in the mini player, preserves the heart on expansion, and skips to the next track', async () => {
    vi.stubGlobal('innerWidth', 360);
    const like = vi.spyOn(catalogueApi, 'like').mockResolvedValue({ liked: true, like_count: 1 });
    const unlike = vi.spyOn(catalogueApi, 'unlike').mockResolvedValue({ liked: false, like_count: 0 });
    try {
      render(<Wrapper><MobileHarness /></Wrapper>);
      fireEvent.click(screen.getByRole('button', { name: 'Start music' }));
      await screen.findByRole('button', { name: 'Pause' });
      const heart = screen.getByRole('button', { name: 'Like First track' });
      expect(heart).toHaveAttribute('aria-pressed', 'false');
      fireEvent.click(heart);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Unlike First track' })).toBeEnabled());
      expect(like).toHaveBeenCalledWith(1);
      fireEvent.click(screen.getByRole('button', { name: 'Open full-screen player' }));
      expect(screen.getByRole('button', { name: 'Unlike First track' })).toBe(heart);
      fireEvent.click(heart);
      await waitFor(() => expect(screen.getByRole('button', { name: 'Like First track' })).toBeEnabled());
      expect(unlike).toHaveBeenCalledWith(1);
      fireEvent.click(screen.getByRole('button', { name: 'Minimize player' }));
      expect(screen.getByRole('button', { name: 'Like First track' })).toBe(heart);
      const next = screen.getByRole('button', { name: 'Next track' });
      expect(next).toBeEnabled();
      expect(next).not.toHaveAttribute('data-tooltip');
      fireEvent.click(next);
      await screen.findByRole('button', { name: 'Like Second track' });
      await waitFor(() => expect(resolveStream).toHaveBeenCalledWith(2, expect.any(AbortSignal)));
      expect(screen.getByRole('button', { name: 'Next track' })).toBeDisabled();
      expect(screen.queryByRole('button', { name: 'Like First track' })).not.toBeInTheDocument();
    } finally {
      like.mockRestore();
      unlike.mockRestore();
    }
  });

  it('closes on a desktop resize and keeps the existing desktop player links', async () => {
    vi.stubGlobal('innerWidth', 360);
    render(<Wrapper><MobileHarness /></Wrapper>);
    fireEvent.click(screen.getByRole('button', { name: 'Start music' }));
    await screen.findByRole('button', { name: 'Pause' });
    fireEvent.click(screen.getByRole('button', { name: 'Open full-screen player' }));
    vi.stubGlobal('innerWidth', 1440);
    fireEvent(window, new Event('resize'));

    expect(screen.queryByRole('dialog', { name: 'Full-screen music player' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Open full-screen player' })).not.toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'First track' })).toHaveAttribute('href', '/tracks/1');
    expect(screen.getByRole('button', { name: 'Pause' })).toBeInTheDocument();
  });
});

describe('System media session', () => {
  const handlers = new Map<MediaSessionAction, MediaSessionActionHandler>();
  const session = {
    metadata: null as MediaMetadataInit | null,
    playbackState: 'none' as MediaSessionPlaybackState,
    setPositionState: vi.fn(),
    setActionHandler: vi.fn((action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      if (handler) handlers.set(action, handler);
      else handlers.delete(action);
    }),
  };
  let original: PropertyDescriptor | undefined;

  beforeEach(() => {
    original = Object.getOwnPropertyDescriptor(navigator, 'mediaSession');
    Object.defineProperty(navigator, 'mediaSession', { configurable: true, value: session });
    vi.stubGlobal('MediaMetadata', class {
      constructor(metadata: MediaMetadataInit) { Object.assign(this, metadata); }
    });
    session.metadata = null;
    session.playbackState = 'none';
    session.setPositionState.mockClear();
    session.setActionHandler.mockClear();
    handlers.clear();
  });

  afterEach(() => {
    cleanup();
    roomPlayback.stopListening();
    roomPlayback.set(null);
    if (original) Object.defineProperty(navigator, 'mediaSession', original);
    else Reflect.deleteProperty(navigator, 'mediaSession');
    vi.restoreAllMocks();
  });

  it('publishes actual metadata, updates on track changes and clears on unmount', async () => {
    const originalTitle = document.title;
    const { result, unmount } = await startPlayer([
      { ...first, cover: '/cover.jpg' }, second,
    ]);
    expect(document.title).toBe(`${first.title} — ${first.artist.username}`);
    expect(document.head.querySelector('link[data-player-artwork]')).toHaveAttribute('href', new URL('/cover.jpg', window.location.href).href);
    expect(session.metadata).toMatchObject({
      title: first.title, artist: first.artist.username,
      artwork: [{ src: new URL('/cover.jpg', window.location.href).href }],
    });
    expect(session.playbackState).toBe('playing');

    const metadata = session.metadata;
    act(() => result.current.seek(40));
    expect(session.metadata).toBe(metadata);
    expect(session.setPositionState).toHaveBeenLastCalledWith({
      duration: 180, position: 40, playbackRate: 1,
    });

    act(() => handlers.get('nexttrack')!({ action: 'nexttrack' }));
    await waitFor(() => expect(result.current.status).toBe('playing'));
    expect(session.metadata).toMatchObject({ title: second.title, artwork: [] });
    expect(document.title).toBe(`${second.title} — ${second.artist.username}`);
    expect(document.head.querySelector('link[data-player-artwork]')).toBeNull();
    // If a browser clears metadata while the tab is inactive, restore on focus.
    session.metadata = null;
    fireEvent(window, new Event('focus'));
    expect(session.metadata).toMatchObject({ title: second.title });
    expect(handlers.has('nexttrack')).toBe(false);
    expect(handlers.has('previoustrack')).toBe(true);
    act(() => handlers.get('previoustrack')!({ action: 'previoustrack' }));
    await waitFor(() => expect(result.current.status).toBe('playing'));
    expect(session.metadata).toMatchObject({ title: first.title });

    unmount();
    expect(document.title).toBe(originalTitle);
    expect(document.head.querySelector('link[data-player-artwork]')).toBeNull();
    expect(session.metadata).toBeNull();
    expect(session.playbackState).toBe('none');
    expect(session.setPositionState).toHaveBeenLastCalledWith();
    expect(handlers.size).toBe(0);
  });

  it('routes system play, pause and seek actions to the current audio', async () => {
    const { result } = await startPlayer();
    const audio = MockAudio.instances[0];
    act(() => handlers.get('pause')!({ action: 'pause' }));
    expect(result.current.status).toBe('paused');
    expect(session.playbackState).toBe('paused');
    act(() => handlers.get('play')!({ action: 'play' }));
    expect(result.current.status).toBe('playing');
    act(() => handlers.get('seekto')!({ action: 'seekto', seekTime: 55 }));
    expect(audio.currentTime).toBe(55);
    act(() => handlers.get('seekforward')!({ action: 'seekforward', seekOffset: 10 }));
    expect(audio.currentTime).toBe(65);
    act(() => handlers.get('seekbackward')!({ action: 'seekbackward', seekOffset: 90 }));
    expect(audio.currentTime).toBe(0);
  });

  it('follows room songs without giving listeners control of the personal queue', async () => {
    const roomSong = { id: 13, title: 'Room track' };
    const details = vi.spyOn(catalogueApi, 'song').mockResolvedValue({
      ...first, ...roomSong, artist: { id: 44, username: 'Room artist' },
      cover: '/room-cover.png', album: null,
    } as Awaited<ReturnType<typeof catalogueApi.song>>);
    const { result } = await startPlayer();
    const previousNext = handlers.get('nexttrack')!;
    act(() => {
      roomPlayback.listen({ roomId: '5', roomName: 'Listening room', song: roomSong });
      roomPlayback.set({
        roomId: '5', roomName: 'Listening room', song: roomSong,
        playing: true, position: 20, duration: 180, status: 'connected', state: null,
      });
      // A queued hardware action must not restart personal playback in the room.
      previousNext({ action: 'nexttrack' });
    });
    expect(session.metadata?.title).toBe(roomSong.title);
    await waitFor(() => expect(session.metadata).toMatchObject({
      title: roomSong.title, artist: 'Room artist',
      artwork: [{ src: new URL('/room-cover.png', window.location.href).href }],
    }));
    expect(details).toHaveBeenCalledWith(13);
    expect(handlers.size).toBe(0);
    expect(result.current.track?.id).toBe(first.id);
    expect(session.setPositionState).toHaveBeenLastCalledWith();

    act(() => { roomPlayback.stopListening(); });
    expect(session.metadata?.title).toBe(first.title);
    expect(handlers.has('nexttrack')).toBe(true);
  });

  it('keeps in-app playback working when individual media actions are unsupported', async () => {
    session.setActionHandler.mockImplementationOnce(() => { throw new Error('Unsupported action'); });
    session.setPositionState.mockImplementationOnce(() => { throw new Error('Unsupported position'); });
    const { result } = await startPlayer();
    expect(result.current.status).toBe('playing');
    expect(session.metadata?.title).toBe(first.title);
    expect(handlers.has('pause')).toBe(true);
  });
});

describe('Resume playback UI', () => {
  const userId = 'resume-playback-ui-test';

  beforeEach(() => {
    clearResumePoint(userId);

    saveResumePoint(userId, {
      song: 1,
      position_seconds: 84,
      queue: [1, 2],
      queue_index: 0,
      shuffle: false,
      repeat: 'off',
      autoplay: false,
    });
  });

  afterEach(() => {
    clearResumePoint(userId);
  });

  function openResumePlayer() {
    render(
      <MemoryRouter>
        <PlayerProvider
          userId={userId}
          resolveStream={resolveStream}
        >
          <PlayerControls />
        </PlayerProvider>
      </MemoryRouter>,
    );
  }

  it('offers explicit recovery and resumes from the saved position', async () => {
    const fetchMock = vi.fn(async () =>
      new Response(JSON.stringify({
        results: [first, second].map((song) => ({
          song,
          stream_url: `https://example.test/audio/${song.id}`,
          expires_at: '2099-01-01T00:00:00Z',
        })),
        unavailable: [],
      }), {
        headers: {
          'Content-Type': 'application/json',
        },
      }),
    );

    vi.stubGlobal('fetch', fetchMock);

    openResumePlayer();

    expect(screen.getByText(
      'Resume your previous session at 1:24.',
    )).toBeInTheDocument();

    expect(resolveStream).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();

    fireEvent.click(screen.getByRole('button', {
      name: 'Resume playback',
    }));

    await screen.findByRole('button', { name: 'Pause' });

    expect(MockAudio.instances[0].currentTime).toBe(84);

    expect(screen.getByRole('button', { name: 'Queue (2)' }))
      .toBeInTheDocument();

    // One batch request for the queue; the other request is the player's
    // like heart looking up the current song.
    expect(
      (fetchMock.mock.calls as unknown[][]).filter(([url]) =>
        String(url).includes('/stream-urls/')),
    ).toHaveLength(1);

    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/stream-urls/'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ song_ids: [1, 2] }),
      }),
    );
  });

  it('allows the user to dismiss the saved session', () => {
    openResumePlayer();

    fireEvent.click(screen.getByRole('button', {
      name: 'Dismiss',
    }));

    expect(loadResumePoint(userId)).toBeNull();

    expect(screen.queryByRole('button', {
      name: 'Resume playback',
    })).not.toBeInTheDocument();

    expect(resolveStream).not.toHaveBeenCalled();
  });

  it('retains the saved session when metadata lookup fails', async () => {
    vi.stubGlobal('fetch', vi.fn()
      .mockRejectedValue(new Error('Network unavailable.')));

    openResumePlayer();

    fireEvent.click(screen.getByRole('button', {
      name: 'Resume playback',
    }));

    expect(await screen.findByRole('alert'))
      .toHaveTextContent(
        'Unable to restore playback. Please try again.',
      );

    expect(loadResumePoint(userId)).not.toBeNull();

    expect(screen.getByRole('button', {
      name: 'Resume playback',
    })).toBeEnabled();
  });
});
