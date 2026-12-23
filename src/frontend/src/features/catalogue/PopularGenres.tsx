// Owner: A (Şevval). What the search page shows before anything is typed:
// the most played genres of the last 30 days, each opening the catalogue filtered by it.

import { useState } from 'react';
import type { CSSProperties } from 'react';
import { Link } from 'react-router-dom';
import { links } from '../../app/paths';
import { discoveryApi } from '../discovery/api';
import type { PopularGenre } from '../discovery/api';
import { EmptyState, LoadingState } from './shared';
import { useLoad } from './useLoad';

/** Shown only when there are no genres to show, so the page is never blank. */
const HINT = 'Use the search bar above to find songs, albums, artists, live rooms and people.';

/**
 * Tile colours: a random starting hue on each visit, then each tile turns the colour
 * wheel by the golden angle (137.5°), so no two tiles share a colour and neighbours
 * always differ clearly. The glow sits in one of four corners, in turn.
 */
const GOLDEN_ANGLE = 137.508;
const CORNERS = ['85% 10%', '15% 100%', '100% 100%', '0% 0%'];

function tileStyle(start: number, index: number): CSSProperties {
  return {
    '--hue': `${Math.round((start + index * GOLDEN_ANGLE) % 360) % 360}`,
    '--corner': CORNERS[index % CORNERS.length],
  } as CSSProperties;
}

function songCount(count: number): string {
  return `${count} ${count === 1 ? 'song' : 'songs'}`;
}

export function PopularGenres() {
  const [state] = useLoad(() => discoveryApi.popularGenres(), 'popular-genres');
  const [startHue] = useState(() => Math.random() * 360);

  if (state.status === 'loading') return <LoadingState label="Loading genres…" />;
  // The genres are a nice-to-have: without them the page still explains the search bar.
  if (state.status === 'error' || !Array.isArray(state.data) || state.data.length === 0) {
    return <EmptyState>{HINT}</EmptyState>;
  }

  return (
    <section className="cat-search-section cat-genres" aria-labelledby="popular-genres-title">
      <header className="cat-section-header">
        <h2 id="popular-genres-title">Popular genres</h2>
      </header>
      <ul className="cat-genre-grid">
        {state.data.map((genre, index) => (
          <GenreTile key={genre.name} genre={genre} style={tileStyle(startHue, index)} />
        ))}
      </ul>
    </section>
  );
}

function GenreTile({ genre, style }: { genre: PopularGenre; style: CSSProperties }) {
  return (
    <li>
      <Link className="cat-genre-tile" style={style} to={links.genre(genre.name)}>
        <span className="cat-genre-name">{genre.name}</span>
        <span className="cat-genre-meta">{songCount(genre.song_count)}</span>
      </Link>
    </li>
  );
}
