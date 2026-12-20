import { lazy, Suspense, useSyncExternalStore } from 'react';
import { onAppearanceChange, storedEffect, storedTheme } from './theme';
import { loadAurora, loadShimmer } from './effects/load';

const Shimmer = lazy(loadShimmer);
const Aurora = lazy(loadAurora);

const snapshot = () => `${storedEffect()}|${storedTheme()}`;

/** The animated background picked in Settings → Appearance; nothing when it is off. */
export function BackgroundEffect() {
  const key = useSyncExternalStore(onAppearanceChange, snapshot, () => 'none|midnight');
  const [effect] = key.split('|');
  if (effect === 'none') return null;

  // Keyed by theme as well, so the colours are read again after a theme change.
  return (
    <div className="fx-layer" aria-hidden="true">
      {/* A fresh boundary per choice: the old effect never lingers while the next one loads. */}
      <Suspense key={key} fallback={null}>
        {effect === 'shimmer' && <Shimmer key={key} />}
        {effect === 'aurora' && <Aurora key={key} />}
      </Suspense>
    </div>
  );
}
