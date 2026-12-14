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
  if (effect === 'fireworks') {
    return <Fireworks />;
  }

  if (effect === 'newyear') {
    return (
      <>
        <div
          className="room-atmosphere atmosphere-newyear"
          aria-hidden="true"
        />
        <SantaSleigh />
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


function Fireworks() {
  const bursts = [
    { x: 20, y: 25, delay: 0, color: '#ffda91' },
    { x: 78, y: 32, delay: 1.1, color: '#c8a2ff' },
    { x: 48, y: 18, delay: 2.2, color: '#ff9ecf' },
    { x: 30, y: 45, delay: 3.3, color: '#9fe8ff' },
    { x: 82, y: 20, delay: 4.4, color: '#ffe38a' },
  ];

  return (
    <div className="room-atmosphere atmosphere-fireworks"
         aria-hidden="true">
      {bursts.map((burst, index) => (
        <div
          key={index}
          className="firework-burst"
          style={{
            '--x': `${burst.x}%`,
            '--y': `${burst.y}%`,
            '--burst-delay': `${burst.delay}s`,
            '--firework-color': burst.color,
          } as CSSProperties}
        >
          <div className="firework-rocket" />
          {Array.from({ length: 48 }, (_, i) => {
            const angle = i * Math.PI * 2 / 48;
            const radius = 48 + (i * 17 % 46);

            return (
              <div
                key={i}
                className="firework-spark"
                style={{
                  '--dx': `${Math.cos(angle) * radius}px`,
                  '--dy': `${Math.sin(angle) * radius}px`,
                  '--angle': `${angle}rad`,
                } as CSSProperties}
              />
            );
          })}
        </div>
      ))}
    </div>
  );
}


function SantaSleigh() {
  return (
    <div className="room-atmosphere atmosphere-santa"
         aria-hidden="true">
      <svg
        className="santa-sleigh"
        viewBox="0 0 320 100"
        fill="currentColor"
        focusable="false"
      >
        <g transform="translate(20 22)">
          {[0, 48, 96, 144].map((x, i) => (
            <g
              key={i}
              transform={`translate(${x} 12)`}
            >
              {/* Reindeer body */}
              <ellipse cx="19" cy="22" rx="13" ry="6" />
              <path d="M8 24 L3 9 L8 6 L14 19 Z" />
              <ellipse
                cx="3" cy="8" rx="7" ry="3.6"
                transform="rotate(-16 3 8)"
              />

              {/* Legs and tail */}
              <path d="M10 26 L0 38 L-6 35 L4 29
                       L6 23 M24 26 L34 36 L41 34
                       L38 39 L30 39 L18 28
                       M30 19 L38 15 L34 24 Z" />

              {/* Antlers */}
              <path
                d="M5 6 L6 -3 L1 -10
                   M6 -3 L13 -8 M5 3 L-2 -3
                   M9 6 L13 -2 L12 -10
                   M13 -2 L20 -7"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
              />
            </g>
          ))}

          {/* Reins */}
          <path
            d="M4 24 Q100 43 212 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.2"
          />

          {/* Sleigh and gift bag */}
          <path d="M192 30 Q201 46 226 46
                   L264 46 Q275 41 279 25
                   L262 27 Q253 34 220 34
                   L203 23 Z" />
          <ellipse cx="256" cy="25" rx="17" ry="15" />

          {/* Santa */}
          <circle cx="225" cy="9" r="7" />
          <path d="M218 6 Q222 -10 235 3
                   L229 8 Z
                   M220 15 Q206 23 214 35
                   L239 35 Q241 19 230 15 Z" />
          <circle cx="235" cy="3" r="2.5" />

          <path
            d="M225 20 L209 15 L200 20"
            fill="none"
            stroke="currentColor"
            strokeWidth="5"
            strokeLinecap="round"
          />

          {/* Sleigh runners */}
          <path
            d="M210 42 L208 52 M261 42 L263 52
               M191 46 Q187 55 204 55 L273 55"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.7"
            strokeLinecap="round"
          />
        </g>
      </svg>
    </div>
  );
}
