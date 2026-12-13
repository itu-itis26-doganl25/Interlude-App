import type { CSSProperties } from 'react';
import './room-atmosphere.css';

export type Atmosphere =
  | 'snow'
  | 'rain'
  | 'stars'
  | 'flowers'
  | 'fireflies'
  | 'bubbles'
  | 'lofi'
  | 'party'
  | 'fireworks'
  | 'newyear'
  | 'cat';

const particles = Array.from({ length: 40 }, (_, i) => ({
  left: `${(i * 37.13) % 100}%`,
  top: `${(i * 23.71) % 100}%`,
  size: `${2 + (i % 4)}px`,
  delay: `${-(i % 17)}s`,
  duration: `${8 + (i % 11)}s`,
  partyDelay: `${(i % 12) * 0.09}s`,
}));

export function RoomAtmosphere({ effect }: {
  effect: Atmosphere;
}) {
  if (effect === 'newyear') {
    return (
      <>
        <div
          className="room-atmosphere atmosphere-newyear"
          aria-hidden="true"
        />
        <RoomAtmosphere effect="snow" />
        <RoomAtmosphere effect="fireworks" />
      </>
    );
  }

  return (
    <div
      className={`room-atmosphere atmosphere-${effect}`}
      aria-hidden="true"
    >
      {effect === 'cat' ? (
        <span className="atmosphere-cat-walker">🐈</span>
      ) : (
        particles.map((particle, i) => (
          <span
            key={i}
            style={{
              '--left': particle.left,
              '--top': particle.top,
              '--size': particle.size,
              '--delay': particle.delay,
              '--duration': particle.duration,
              '--party-delay': particle.partyDelay,
            } as CSSProperties}
          >
            {effect === 'flowers'
              ? ['✿', '❀', '✽'][i % 3]
              : null}
          </span>
        ))
      )}
    </div>
  );
}
