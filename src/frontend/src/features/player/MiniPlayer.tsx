import type { ReactNode } from 'react';
import { Icon } from '../../components/Icon';

/** Collapsed phone bar. All other actions live in the expanded player. */
export function MiniPlayer({ artwork, title, subtitle, position, duration, onExpand, children, error }: {
  artwork: ReactNode;
  title: string;
  subtitle: string;
  position: number;
  duration: number;
  onExpand: () => void;
  children: ReactNode;
  error?: string;
}) {
  const known = Number.isFinite(duration) && duration > 0;
  const elapsed = known && Number.isFinite(position) ? Math.min(duration, Math.max(0, position)) : 0;

  return (
    <div className="player-controls player-controls-compact">
      <div className="player-mini-row">
        <button type="button" className="player-track-open" onClick={onExpand} aria-label="Open full-screen player">
          {artwork}
          <span className="player-message">
            <strong>{title}</strong>
            <span>{subtitle}</span>
          </span>
          <Icon name="chevron-up" />
        </button>
        {children}
      </div>
      {known && <progress className="player-mini-progress" max={duration} value={elapsed} aria-label="Playback progress" />}
      {error && <span className="player-mini-error" role="alert">{error}</span>}
    </div>
  );
}
