// Owner: A (Şevval). Catalogue browse page (WBS-7.2, FR-17, FR-18).
// Every filter lives in the URL (?view=albums&genre=jazz&page=2) so Back,
// reload and shared links keep the same view.

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useSearchParams } from 'react-router-dom';
import { catalogueApi, PAGE_SIZE } from './api';
import type { AlbumOrdering, SongOrdering } from './api';
import {
  AlbumCard, EmptyState, ErrorState, LoadingState, Pager, SongGrid, SongTile,
} from './shared';
import { useLoad } from './useLoad';
import './catalogue.css';

type View = 'songs' | 'albums';

const FILTER_DELAY_MS = 300;

const SONG_SORTS: { value: SongOrdering; label: string }[] = [
  { value: '-created_at', label: 'Newest' },
  { value: '-play_count', label: 'Most popular' },
  { value: 'title', label: 'Title A–Z' },
];

const ALBUM_SORTS: { value: AlbumOrdering; label: string }[] = [
  { value: '-created_at', label: 'Newest' },
  { value: '-release_date', label: 'Release date' },
  { value: 'title', label: 'Title A–Z' },
];

function pageNumber(raw: string | null): number {
  const page = Number(raw);
  return Number.isInteger(page) && page > 0 ? page : 1;
}

function pickSort<T extends string>(raw: string | null, options: { value: T }[]): T {
  return options.find((option) => option.value === raw)?.value ?? options[0].value;
}

export function CataloguePage() {
  const [params, setParams] = useSearchParams();
  const view: View = params.get('view') === 'albums' ? 'albums' : 'songs';
  const filter = params.get('filter') ?? '';
  const genre = params.get('genre') ?? '';
  const page = pageNumber(params.get('page'));

  /** Changes some parameters; anything that changes the results goes back to page 1. */
  function update(changes: Record<string, string>, keepPage = false) {
    // Built from the latest URL, so a delayed filter update can't undo a newer change.
    setParams((current) => {
      const next = new URLSearchParams(current);
      for (const [key, value] of Object.entries(changes)) {
        if (value) next.set(key, value); else next.delete(key);
      }
      if (!keepPage) next.delete('page');
      return next;
    });
  }

  return (
    <section className="page-container cat-page" aria-label="Music catalogue">
      <div className="page-eyebrow"><span className="eyebrow-line" />DISCOVER</div>
      <h1 className="page-heading">Music catalogue</h1>
      <p className="page-lede">Every song and album on Interlude, newest first. Dig through the crates.</p>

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
      />

      {view === 'songs'
        ? <SongResults filter={filter} genre={genre}
            sort={pickSort(params.get('sort'), SONG_SORTS)} page={page}
            onPage={(n) => update({ page: n > 1 ? String(n) : '' }, true)} />
        : <AlbumResults filter={filter}
            sort={pickSort(params.get('sort'), ALBUM_SORTS)} page={page}
            onPage={(n) => update({ page: n > 1 ? String(n) : '' }, true)} />}
    </section>
  );
}

function FilterBar({ view, filter, genre, sort, onChange }: {
  view: View;
  filter: string;
  genre: string;
  sort: string | null;
  onChange: (changes: Record<string, string>) => void;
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
    </div>
  );
}

const totalPages = (count: number) => Math.max(1, Math.ceil(count / PAGE_SIZE));

function SongResults({ filter, genre, sort, page, onPage }: {
  filter: string; genre: string; sort: SongOrdering; page: number; onPage: (page: number) => void;
}) {
  const [state, retry] = useLoad(
    () => catalogueApi.songs({ page, search: filter, genre, ordering: sort }),
    JSON.stringify([filter, genre, sort, page]),
  );

  if (state.status === 'loading') return <LoadingState label="Loading songs…" />;
  if (state.status === 'error') {
    return state.notFound && page > 1
      ? <ErrorState message="That page doesn't exist." onRetry={() => onPage(1)} retryLabel="Go to page 1" />
      : <ErrorState message="We couldn't load the songs." onRetry={retry} />;
  }
  const { results, count, next, previous } = state.data;
  if (results.length === 0) {
    return <EmptyState>{filter || genre ? 'No songs match these filters.' : 'No songs have been published yet.'}</EmptyState>;
  }
  return (
    <div className="cat-results" aria-busy={state.refreshing}>
      <p className="cat-count">{count} {count === 1 ? 'song' : 'songs'}</p>
      <SongGrid label="Songs">
        {results.map((song) => <SongTile key={song.id} song={song} />)}
      </SongGrid>
      <Pager page={page} total={totalPages(count)} hasPrevious={!!previous} hasNext={!!next} onPage={onPage} />
    </div>
  );
}

function AlbumResults({ filter, sort, page, onPage }: {
  filter: string; sort: AlbumOrdering; page: number; onPage: (page: number) => void;
}) {
  const [state, retry] = useLoad(
    () => catalogueApi.albums({ page, search: filter, ordering: sort }),
    JSON.stringify([filter, sort, page]),
  );

  if (state.status === 'loading') return <LoadingState label="Loading albums…" />;
  if (state.status === 'error') {
    return state.notFound && page > 1
      ? <ErrorState message="That page doesn't exist." onRetry={() => onPage(1)} retryLabel="Go to page 1" />
      : <ErrorState message="We couldn't load the albums." onRetry={retry} />;
  }
  const { results, count, next, previous } = state.data;
  if (results.length === 0) {
    return <EmptyState>{filter ? 'No albums match this filter.' : 'No albums have been released yet.'}</EmptyState>;
  }
  return (
    <div className="cat-results" aria-busy={state.refreshing}>
      <p className="cat-count">{count} {count === 1 ? 'album' : 'albums'}</p>
      <div className="cat-album-grid">
        {results.map((album) => <AlbumCard key={album.id} album={album} />)}
      </div>
      <Pager page={page} total={totalPages(count)} hasPrevious={!!previous} hasNext={!!next} onPage={onPage} />
    </div>
  );
}
