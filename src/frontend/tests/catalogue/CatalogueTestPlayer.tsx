// Contributor: B (Lara Doğan).
// Player and playlist integration (WBS-8.2, WBS-8.4).

import type { ReactNode } from 'react';
import { vi } from 'vitest';

import { PlayerProvider } from '../../src/features/player/PlayerProvider';
import { usePlayer } from '../../src/features/player/PlayerContext';
import type { StreamResolver } from '../../src/features/player/types';

const resolveStream: StreamResolver = async (id) =>
  `https://example.test/audio/${id}`;

export function mockCatalogueAudio() {
  class MockCatalogueAudio extends EventTarget {
    src = '';
    preload = '';
    currentTime = 0;
    duration = 240;
    volume = 1;
    muted = false;
    ended = false;

    async play() {
      this.dispatchEvent(new Event('playing'));
    }

    pause() {
      this.dispatchEvent(new Event('pause'));
    }

    load() {}

    removeAttribute(attribute: string) {
      if (attribute === 'src') this.src = '';
    }
  }

  vi.stubGlobal('Audio', MockCatalogueAudio);
}

function PlayerProbe() {
  const player = usePlayer();

  return (
    <div hidden>
      <span data-testid="queue-ids">
        {player.queue.tracks.map((track) => track.id).join(',')}
      </span>
      <span data-testid="current-track">
        {player.track?.id ?? ''}
      </span>
      <span data-testid="playback-status">
        {player.status}
      </span>
    </div>
  );
}

export function CatalogueTestPlayer({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <PlayerProvider resolveStream={resolveStream}>
      {children}
      <PlayerProbe />
    </PlayerProvider>
  );
}