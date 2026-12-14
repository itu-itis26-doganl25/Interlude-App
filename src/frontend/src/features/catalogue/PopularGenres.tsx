// Owner: A (Şevval). What the search page shows before anything is typed:
// the most played genres of the last 30 days, each opening the catalogue filtered by it.

import { Link } from 'react-router-dom';
import { paths } from '../../app/paths';
import { discoveryApi } from '../discovery/api';
import type { PopularGenre } from '../discovery/api';
import { EmptyState, LoadingState } from './shared';
import { useLoad } from './useLoad';

/** Shown only when there are no genres to show, so the page is never blank. */
const HINT = 'Use the search bar above to find songs, albums, artists, live rooms and people.';

/** Tile colours, picked by position so the grid always looks the same. */
const TONES = 6;

function genreLink(name: string): string {
  return `${paths.catalogue}?${new URLSearchParams({ genre: name })}`;
}

function songCount(count: number): string {
  return `${count} ${count === 1 ? 'song' : 'songs'}`;
}

export function PopularGenres() {
  const [state] = useLoad(() => discoveryApi.popularGenres(), 'popular-genres');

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
          <GenreTile key={genre.name} genre={genre} tone={index % TONES} />
        ))}
      </ul>
    </section>
  );
}

function GenreTile({ genre, tone }: { genre: PopularGenre; tone: number }) {
  return (
    <li>
      <Link className={`cat-genre-tile cat-genre-tone-${tone}`} to={genreLink(genre.name)}>
        <span className="cat-genre-name">{genre.name}</span>
        <span className="cat-genre-meta">{songCount(genre.song_count)}</span>
      </Link>
    </li>
  );
}
