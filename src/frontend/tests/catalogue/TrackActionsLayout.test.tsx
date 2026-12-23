import { cleanup, render, screen } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, expect, it } from 'vitest';
import { TrackActions } from '../../src/features/player/TrackActions';
import { CatalogueTestPlayer } from './CatalogueTestPlayer';

afterEach(cleanup);

it('centres play between queue and playlist actions on the song detail', () => {
  render(
    <MemoryRouter>
      <CatalogueTestPlayer>
        <TrackActions size="md" track={{ id: 3, title: 'Reckoner', artist: { id: 5, username: 'radiohead' }, duration_seconds: 290 }} />
      </CatalogueTestPlayer>
    </MemoryRouter>,
  );
  const play = screen.getByRole('button', { name: 'Play Reckoner' });
  const actions = play.closest('.track-actions');
  expect(actions).toHaveClass('track-actions-centered');
  expect(actions?.children[1]).toBe(play);
});
