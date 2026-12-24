import type { ReactNode } from 'react';
import { Icon } from '../../components/Icon';

interface MiniPlayerTrackProps {
  artwork: ReactNode;
  title: string;
  subtitle: string;
  onExpand: () => void;
  showChevron?: boolean;
}

export function MiniPlayerTrack({ artwork, title, subtitle, onExpand, showChevron = true }: MiniPlayerTrackProps) {
  return (
    <button type="button" className="player-track-open" onClick={onExpand} aria-label="Open full-screen player">
      {artwork}
      <span className="player-message">
        <strong>{title}</strong>
        <span>{subtitle}</span>
      </span>
      {showChevron && <Icon name="chevron-up" />}
    </button>
  );
}

export function MiniPlayerProgress({ position, duration }: { position: number; duration: number }) {
  const known = Number.isFinite(duration) && duration > 0;
  const elapsed = known && Number.isFinite(position) ? Math.min(duration, Math.max(0, position)) : 0;
  return known ? <progress className="player-mini-progress" max={duration} value={elapsed} aria-label="Playback progress" /> : null;
}

/** Collapsed room bar. Personal playback shares the track and progress UI. */
export function MiniPlayer({ artwork, title, subtitle, position, duration, onExpand, children, error }: MiniPlayerTrackProps & {
  position: number;
  duration: number;
  children: ReactNode;
  error?: string;
}) {
  return (
    <div className="player-controls player-controls-compact">
      <div className="player-mini-row">
        <MiniPlayerTrack artwork={artwork} title={title} subtitle={subtitle} onExpand={onExpand} />
        {children}
      </div>
      <MiniPlayerProgress position={position} duration={duration} />
      {error && <span className="player-mini-error" role="alert">{error}</span>}
    </div>
  );
}
