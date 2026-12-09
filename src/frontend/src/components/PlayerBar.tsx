import { useContext } from 'react';
import type { ReactNode } from 'react';
import { PlayerContext } from '../features/player/PlayerContext';
import { PlayerControls } from '../features/player/PlayerControls';
import { Icon } from './Icon';

/** Stable shared shell slot. Player owner mounts real controls here in WBS-8.2. */
export function PlayerBar({ children }: { children?: ReactNode }) {
  const player = useContext(PlayerContext);
  return (
    <section className="player-bar" aria-label="Music player">
      {children ?? (player ? <PlayerControls /> : (
        <>
          <span className="player-art" aria-hidden="true"><Icon name="disc" /></span>
          <div className="player-message"><strong>Nothing playing yet</strong><span>Choose a track to start listening.</span></div>
          <span className="player-label">PLAYER · COMING WITH STREAMING</span>
        </>
      ))}
    </section>
  );
}
