// Contributor: B (Lara Doğan).
// Player and playlist integration (WBS-8.2, WBS-8.4).

import type { ReactNode } from 'react';

import { PlayerProvider } from '../../src/features/player/PlayerProvider';
import type { StreamResolver } from '../../src/features/player/types';

const resolveStream: StreamResolver = async (id) =>
  `https://example.test/audio/${id}`;

export function CatalogueTestPlayer({
  children,
}: {
  children: ReactNode;
}) {
  return (
    <PlayerProvider resolveStream={resolveStream}>
      {children}
    </PlayerProvider>
  );
}