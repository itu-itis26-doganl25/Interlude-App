import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { PlayerContext } from '../../src/features/player/PlayerContext';
import type { PlayerContextValue } from '../../src/features/player/PlayerContext';
import { PlayerQueue } from '../../src/features/player/PlayerQueue';

const artist = { id: 1, username: 'artist' };
const tracks = [
  { id: 1, title: 'One', artist, duration_seconds: 10, cover: 'https://media.test/one.jpg' },
  { id: 2, title: 'Two', artist, duration_seconds: 10, cover: 'https://media.test/two.jpg' },
  { id: 3, title: 'Three', artist, duration_seconds: 10, cover: null },
];

afterEach(cleanup);

function openQueue() {
  const player = {
    queue: { tracks, index: 0 }, repeat: 'off', remove: vi.fn(),
  } as unknown as PlayerContextValue;
  render(<PlayerContext.Provider value={player}><PlayerQueue /></PlayerContext.Provider>);
  fireEvent.click(screen.getByRole('button', { name: 'Queue (3)' }));
}

const row = (title: string) => screen.getByText(title).closest('li')!;

describe('Queue covers', () => {
  it('shows the cover of the playing song and of the next ones', () => {
    openQueue();
    expect(row('One').querySelector('img')).toHaveAttribute('src', 'https://media.test/one.jpg');
    expect(row('Two').querySelector('img')).toHaveAttribute('src', 'https://media.test/two.jpg');
  });

  it('shows the icon when there is no cover or it cannot be loaded', () => {
    openQueue();
    expect(row('Three').querySelector('img')).toBeNull();
    expect(row('Three').querySelector('.player-queue-art svg')).not.toBeNull();

    fireEvent.error(row('Two').querySelector('img')!);
    expect(row('Two').querySelector('img')).toBeNull();
    expect(row('Two').querySelector('.player-queue-art svg')).not.toBeNull();
  });
});
