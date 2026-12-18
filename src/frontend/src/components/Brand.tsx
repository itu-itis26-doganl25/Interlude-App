// Owner: B (Lara Doğan). Shared branding component (WBS-1.5).

import { useId } from 'react';
import { Link } from 'react-router-dom';
import { paths } from '../app/paths';

/**
 * The mark: an interlude is the pause between two parts of a piece, so the logo is
 * a pause sign cut out of a spinning acid record. The second bar drops lower, like
 * a beat that lands late.
 */
export function BrandMark({ size = 34 }: { size?: number }) {
  const id = useId();
  return (
    <svg className="brand-mark" width={size} height={size} viewBox="0 0 40 40" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}-acid`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#ffd27a" />
          <stop offset=".35" stopColor="#ff6a3d" />
          <stop offset=".7" stopColor="#e8456b" />
          <stop offset="1" stopColor="#7b6cff" />
        </linearGradient>
        <mask id={`${id}-cut`}>
          <rect width="40" height="40" fill="#fff" />
          <rect x="12.5" y="10" width="5.5" height="16" fill="#000" />
          <rect x="22" y="14" width="5.5" height="16" fill="#000" />
        </mask>
      </defs>
      <g className="brand-mark-disc">
        <circle cx="20" cy="20" r="19" fill={`url(#${id}-acid)`} mask={`url(#${id}-cut)`} />
      </g>
    </svg>
  );
}

export function Brand() {
  return (
    <Link className="brand" to={paths.home} aria-label="Interlude home">
      <BrandMark />
      <span className="brand-word">interlude<span className="brand-dot">.</span></span>
    </Link>
  );
}
