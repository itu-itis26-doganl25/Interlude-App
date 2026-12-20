// Owner: B (Lara Doğan). Shared branding component (WBS-1.5).
// Glass UI: the wordmark in the site font with a CD behind its last letters. The disc takes
// the theme's colours, rolls in when the page loads and then turns slowly.

import { Link } from 'react-router-dom';
import { paths } from '../app/paths';

export function Brand() {
  return (
    <Link className="brand" to={paths.home} aria-label="Interlude home">
      <span className="brand-cd" aria-hidden="true" />
      <span className="brand-word">Interlude<span className="brand-dot">.</span></span>
    </Link>
  );
}
