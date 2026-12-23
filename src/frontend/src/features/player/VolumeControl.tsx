import { useState } from 'react';
import type { CSSProperties } from 'react';
import { Icon } from '../../components/Icon';

/** Some mobile browsers intentionally expose only device-level volume. Probe
 * an unloaded element so we never change the real playback or start audio. */
function supportsMediaVolume() {
  try {
    const probe = document.createElement('audio');
    probe.volume = 0.5;
    return Math.abs(probe.volume - 0.5) < 0.01;
  } catch {
    return false;
  }
}

export function VolumeControl({ volume, muted, onVolume, onMute }: {
  volume: number;
  muted: boolean;
  onVolume: (value: number) => void;
  onMute: () => void;
}) {
  const [adjustable] = useState(supportsMediaVolume);
  const level = muted ? 0 : volume;
  return <>
    <button type="button" className="player-icon-button" onClick={onMute}
      aria-label={muted ? 'Unmute' : 'Mute'} data-tooltip={muted ? 'Unmute' : 'Mute'}>
      <Icon name={muted || (adjustable && level === 0) ? 'volume-off' : 'volume'} />
    </button>
    {adjustable ? (
      <input type="range" aria-label="Volume" min={0} max={1} step={0.01}
        value={level} style={{ '--fill': `${level * 100}%` } as CSSProperties}
        onChange={(event) => onVolume(Number(event.target.value))} />
    ) : <span className="player-device-volume">Use device volume buttons</span>}
  </>;
}
