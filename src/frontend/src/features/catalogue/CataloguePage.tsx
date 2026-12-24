// Owner: A (Şevval). Catalogue browse page (WBS-7.2, FR-17, FR-18).
// Every filter lives in the URL (?view=albums&genre=jazz&sort=shuffle&seed=4) so Back,
// reload and shared links keep the same view. Lists load more as you scroll (no pages).

import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { catalogueApi } from './api';
import type { AlbumOrdering, SongOrdering } from './api';
import {
  AlbumCard, EmptyState, ErrorState, LoadingState, LoadMore, SongList, SongRow,
} from './shared';
import { useLoad } from './useLoad';
import { useMorePages } from './useMorePages';
import { Icon } from '../../components/Icon';
import './catalogue.css';

type View = 'songs' | 'albums';

const FILTER_DELAY_MS = 300;

const SONG_SORTS: { value: SongOrdering; label: string }[] = [
  { value: '-created_at', label: 'Newest' },
  { value: '-play_count', label: 'Most popular' },
  { value: 'title', label: 'Title A–Z' },
  { value: 'shuffle', label: 'Shuffle' },
];

const ALBUM_SORTS: { value: AlbumOrdering; label: string }[] = [
  { value: '-created_at', label: 'Newest' },
  { value: '-release_date', label: 'Release date' },
  { value: 'title', label: 'Title A–Z' },
];

/** A fresh shuffle order. */
const newSeed = () => String(Math.floor(Math.random() * 1_000_000) + 1);

function seedNumber(raw: string | null): number {
  const seed = Number(raw);
  return Number.isInteger(seed) && seed > 0 ? seed : 1;
}

function pickSort<T extends string>(raw: string | null, options: { value: T }[]): T {
  return options.find((option) => option.value === raw)?.value ?? options[0].value;
}

export function CataloguePage() {
  const [params, setParams] = useSearchParams();
  const view: View = params.get('view') === 'albums' ? 'albums' : 'songs';
  const filter = params.get('filter') ?? '';
  const genre = params.get('genre') ?? '';
  const seed = seedNumber(params.get('seed'));

  /** Changes some parameters. Picking "Shuffle" also picks a new random order. */
  function update(changes: Record<string, string>) {
    // Built from the latest URL, so a delayed filter update can't undo a newer change.
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value); else next.delete(key);
      }
      next.delete('page'); // old links had pages; the list now scrolls
      if (next.get('sort') !== 'shuffle') next.delete('seed');
      else if (!next.get('seed')) next.set('seed', newSeed());
      return next;
    });
  }

  return (
    <section className="page-container cat-page" aria-label="Music catalogue">
      <h1 className="page-heading">Music catalogue</h1>
      <p className="page-lede">Browse music from independent artists.</p>

      <div className="cat-tabs" role="tablist" aria-label="Catalogue view">
        {(['songs', 'albums'] as const).map((tab) => (
          <button key={tab} type="button" role="tab" aria-selected={view === tab}
            className={`cat-tab${view === tab ? ' cat-tab-active' : ''}`}
            onClick={() => update({ view: tab === 'songs' ? '' : tab, genre: '', sort: '' })}>
            {tab === 'songs' ? 'Songs' : 'Albums'}
          </button>
        ))}
      </div>

      <FilterBar
        key={view}
        view={view}
        filter={filter}
        genre={genre}
        sort={params.get('sort')}
        onChange={update}
        onReshuffle={() => update({ seed: newSeed() })}
      />

      {view === 'songs'
        ? <SongResults filter={filter} genre={genre} sort={pickSort(params.get('sort'), SONG_SORTS)} seed={seed} />
        : <AlbumResults filter={filter} sort={pickSort(params.get('sort'), ALBUM_SORTS)} />}
    </section>
  );
}

function FilterBar({ view, filter, genre, sort, onChange, onReshuffle }: {
  view: View;
  filter: string;
  genre: string;
  sort: string | null;
  onChange: (changes: Record<string, string>) => void;
  onReshuffle: () => void;
}) {
  const [text, setText] = useState(filter);
  const [genres, setGenres] = useState<string[]>([]);
  useEffect(() => setText(filter), [filter]);

  // Filter as the user types, once they pause; Enter applies it straight away.
  useEffect(() => {
    if (text.trim() === filter) return;
    const timer = setTimeout(() => onChange({ filter: text.trim() }), FILTER_DELAY_MS);
    return () => clearTimeout(timer);
    // `onChange` is new on every render; only the text matters here.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, filter]);

  useEffect(() => {
    if (view !== 'songs') return;
    let active = true;
    // The genre list is a nice-to-have: if it fails, the filter just isn't offered.
    catalogueApi.genres()
      .then((list) => { if (active) setGenres(list); })
      .catch(() => undefined);
    return () => { active = false; };
  }, [view]);

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    onChange({ filter: text.trim() });
  }

  const sorts = view === 'songs' ? SONG_SORTS : ALBUM_SORTS;
  const noun = view === 'songs' ? 'songs' : 'albums';

  return (
    <div className="cat-filters">
      <form className="cat-filter-form" role="search" onSubmit={submit}>
        <input type="search" aria-label={`Filter ${noun}`} placeholder={`Filter ${noun} by title or artist`}
          value={text} maxLength={100} onChange={(event) => setText(event.target.value)} />
      </form>
      {view === 'songs' && genres.length > 0 && (
        <label className="cat-select">
          <span>Genre</span>
          <select value={genre} onChange={(event) => onChange({ genre: event.target.value })}>
            <option value="">All genres</option>
            {genres.map((name) => <option key={name} value={name}>{name}</option>)}
          </select>
        </label>
      )}
      <label className="cat-select">
        <span>Sort by</span>
        <select value={pickSort(sort, sorts)} onChange={(event) => onChange({ sort: event.target.value })}>
          {sorts.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
        </select>
      </label>
      {view === 'songs' && pickSort(sort, sorts) === 'shuffle' && (
        <button type="button" className="button button-ghost cat-reshuffle" onClick={onReshuffle}>
          <Icon name="shuffle" /> Shuffle again
        </button>
      )}
    </div>
  );
}

/** Songs, newest first by default, loading more as you scroll (no pages). */
function SongResults({ filter, genre, sort, seed }: {
  filter: string; genre: string; sort: SongOrdering; seed: number;
}) {
  const [state, retry] = useLoad(
    () => catalogueApi.songs({ page: 1, search: filter, genre, ordering: sort, seed }),
    JSON.stringify([filter, genre, sort, seed]),
  );
  const fetchPage = useCallback(
    (page: number) => catalogueApi.songs({ page, search: filter, genre, ordering: sort, seed }),
    [filter, genre, sort, seed],
  );
  const more = useMorePages(state.status === 'ready' ? state.data : null, fetchPage);

  if (state.status === 'loading') return <LoadingState label="Loading songs…" />;
  if (state.status === 'error') return <ErrorState message="We couldn't load the songs." onRetry={retry} />;
  const { count } = state.data;
  if (more.items.length === 0) {
    return <EmptyState>{filter || genre ? 'No songs match these filters.' : 'No songs have been published yet.'}</EmptyState>;
  }
  return (
    <div className="cat-results" aria-busy={state.refreshing}>
      <p className="cat-count">{count} {count === 1 ? 'song' : 'songs'}</p>
      <SongList label="Songs">
        {more.items.map((song) => <SongRow key={song.id} song={song} />)}
      </SongList>
      <LoadMore label="songs" hasNext={more.hasNext} loading={more.loading} error={more.error} onMore={more.loadMore} />
    </div>
  );
}

function AlbumResults({ filter, sort }: { filter: string; sort: AlbumOrdering }) {
  const [state, retry] = useLoad(
    () => catalogueApi.albums({ page: 1, search: filter, ordering: sort }),
    JSON.stringify([filter, sort]),
  );
  const fetchPage = useCallback(
    (page: number) => catalogueApi.albums({ page, search: filter, ordering: sort }),
    [filter, sort],
  );
  const more = useMorePages(state.status === 'ready' ? state.data : null, fetchPage);

  if (state.status === 'loading') return <LoadingState label="Loading albums…" />;
  if (state.status === 'error') return <ErrorState message="We couldn't load the albums." onRetry={retry} />;
  const { count } = state.data;
  if (more.items.length === 0) {
    return <EmptyState>{filter ? 'No albums match this filter.' : 'No albums have been released yet.'}</EmptyState>;
  }
  return (
    <div className="cat-results" aria-busy={state.refreshing}>
      <p className="cat-count">{count} {count === 1 ? 'album' : 'albums'}</p>
      <div className="cat-album-grid">
        {more.items.map((album) => <AlbumCard key={album.id} album={album} />)}
      </div>
      <LoadMore label="albums" hasNext={more.hasNext} loading={more.loading} error={more.error} onMore={more.loadMore} />
    </div>
  );
}
