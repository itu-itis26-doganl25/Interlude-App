// Owner: A (Şevval). Search page (WBS-7.2, FR-19), using the combined search API (WBS-7.1).
//   /search?q=blue                  overview: the best matches of every section
//   /search?q=blue&type=song&page=2 one section, paginated ("See all")

import type { ReactNode } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { links } from '../../app/paths';
import { Icon } from '../../components/Icon';
import type { IconName } from '../../components/Icon';
import { Avatar } from '../profiles/Avatar';
import { FollowButton } from '../profiles/FollowButton';
import { catalogueApi, PAGE_SIZE } from './api';
import type {
  AlbumResult, ArtistResult, PersonFields, RoomResult, SearchResponse, SearchType, SongResult,
  UserResult,
} from './api';
import {
  AlbumCard, EmptyState, ErrorState, LoadingState, Pager, SongList, SongRow,
} from './shared';
import { useLoad } from './useLoad';
import './catalogue.css';

const OVERVIEW_LIMIT = 5;

/** Page order of the sections, with the response key each one reads. */
const SECTIONS: { type: SearchType; key: Exclude<keyof SearchResponse, 'query'>; title: string }[] = [
  { type: 'artist', key: 'artists', title: 'Artists' },
  { type: 'song', key: 'songs', title: 'Songs' },
  { type: 'album', key: 'albums', title: 'Albums' },
  { type: 'room', key: 'rooms', title: 'Live rooms' },
  { type: 'user', key: 'users', title: 'People' },
];

function sectionFor(raw: string | null) {
  return SECTIONS.find((section) => section.type === raw) ?? null;
}

function pageNumber(raw: string | null): number {
  const page = Number(raw);
  return Number.isInteger(page) && page > 0 ? page : 1;
}

function searchLink(query: string, type?: SearchType): string {
  const params = new URLSearchParams({ q: query });
  if (type) params.set('type', type);
  return `/search?${params}`;
}

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const query = (params.get('q') ?? '').trim();
  const section = sectionFor(params.get('type'));
  const page = pageNumber(params.get('page'));


  return (
    <section className="page-container cat-page" aria-label="Search">
      <div className="page-eyebrow"><span className="eyebrow-line" />DISCOVER</div>
      {/* The top bar holds the search box; this heading is for screen readers. */}
      <h1 className="cat-visually-hidden">Search music</h1>

      {!query ? (
        <EmptyState>Use the search bar above to find songs, albums, artists, live rooms and people.</EmptyState>
      ) : section ? (
        <OneSection query={query} section={section} page={page}
          onPage={(n) => setParams((current) => {
            const next = new URLSearchParams(current);
            if (n > 1) next.set('page', String(n)); else next.delete('page');
            return next;
          })} />
      ) : (
        <Overview query={query} />
      )}
    </section>
  );
}

function Overview({ query }: { query: string }) {
  const [state, retry] = useLoad(() => catalogueApi.search(query, OVERVIEW_LIMIT), query);

  if (state.status === 'loading') return <LoadingState label="Searching…" />;
  if (state.status === 'error') {
    return <ErrorState message="Search isn't working right now." onRetry={retry} />;
  }
  const data = state.data;
  const found = SECTIONS.filter(({ key }) => data[key].count > 0);
  if (found.length === 0) {
    return <EmptyState>No results for “{query}”. Check the spelling or try fewer words.</EmptyState>;
  }

  return (
    <div className="cat-search-sections" aria-busy={state.refreshing}>
      {found.map(({ type, key, title }) => {
        const { count, results } = data[key];
        return (
          <section key={key} className="cat-search-section" aria-label={title}>
            <header className="cat-section-header">
              <h2>{title} <span className="cat-muted">{count}</span></h2>
              {count > results.length && (
                <Link className="text-link" to={searchLink(query, type)}>
                  See all {count} <Icon name="arrow" width="15" height="15" />
                </Link>
              )}
            </header>
            <Results type={type} results={results} />
          </section>
        );
      })}
    </div>
  );
}

function OneSection({ query, section, page, onPage }: {
  query: string;
  section: (typeof SECTIONS)[number];
  page: number;
  onPage: (page: number) => void;
}) {
  const [state, retry] = useLoad(
    () => catalogueApi.searchType<unknown>(query, section.type, page),
    JSON.stringify([query, section.type, page]),
  );

  let body: ReactNode;
  if (state.status === 'loading') {
    body = <LoadingState label="Searching…" />;
  } else if (state.status === 'error') {
    body = state.notFound && page > 1
      ? <ErrorState message="That page doesn't exist." onRetry={() => onPage(1)} retryLabel="Go to page 1" />
      : <ErrorState message="Search isn't working right now." onRetry={retry} />;
  } else if (state.data.results.length === 0) {
    body = <EmptyState>No {section.title.toLowerCase()} match “{query}”.</EmptyState>;
  } else {
    const { count, next, previous, results } = state.data;
    body = (
      <div className="cat-results" aria-busy={state.refreshing}>
        <p className="cat-count">{count} {count === 1 ? 'result' : 'results'}</p>
        <Results type={section.type} results={results} />
        <Pager page={page} total={Math.max(1, Math.ceil(count / PAGE_SIZE))}
          hasPrevious={!!previous} hasNext={!!next} onPage={onPage} />
      </div>
    );
  }

  return (
    <section className="cat-search-section" aria-label={section.title}>
      <Link className="text-link cat-back" to={searchLink(query)}>← All results for “{query}”</Link>
      <h2>{section.title}</h2>
      {body}
    </section>
  );
}

/** The rows of one section; `results` matches the section's type. */
function Results({ type, results }: { type: SearchType; results: unknown[] }) {
  switch (type) {
    case 'song':
      return (
        <SongList label="Songs">
          {(results as SongResult[]).map((song) => <SongRow key={song.id} song={song} />)}
        </SongList>
      );
    case 'album':
      return (
        <div className="cat-album-grid">
          {(results as AlbumResult[]).map((album) => <AlbumCard key={album.id} album={album} />)}
        </div>
      );
    case 'artist':
      return (
        <PersonList label="Artists">
          {(results as ArtistResult[]).map((artist) => (
            <Person key={artist.id} person={artist} to={links.musician(String(artist.id))}
              name={artist.display_name || artist.username}
              detail={`@${artist.username} · Artist · ${artist.song_count} ${artist.song_count === 1 ? 'song' : 'songs'}`}
              action={<FollowButton userId={artist.id} name={artist.display_name || artist.username}
                following={artist.is_following ?? false} />} />
          ))}
        </PersonList>
      );
    case 'user':
      return (
        <PersonList label="People">
          {(results as UserResult[]).map((user) => (
            <Person key={user.id} person={user} to={links.user(String(user.id))}
              name={user.display_name || user.username} detail={`@${user.username} · Listener`}
              action={<FollowButton userId={user.id} name={user.display_name || user.username}
                following={user.is_following ?? false} />} />
          ))}
        </PersonList>
      );
    case 'room':
      return (
        <PersonList label="Live rooms">
          {(results as RoomResult[]).map((room) => (
            <Person key={room.id} icon="rooms" to={links.room(String(room.id))} name={room.name}
              detail={[
                `Hosted by ${room.host.username}`,
                `${room.participant_count}/${room.capacity} listening`,
                room.current_song ? `Playing ${room.current_song.title}` : null,
              ].filter(Boolean).join(' · ')} />
          ))}
        </PersonList>
      );
  }
}

function PersonList({ label, children }: { label: string; children: ReactNode }) {
  return <ul className="cat-person-list" aria-label={label}>{children}</ul>;
}

/** People show their picture (or initials, as on profiles, WBS-4.7); rooms show an icon. */
function Person({ icon, person, to, name, detail, action }: {
  icon?: IconName;
  person?: PersonFields & { username: string };
  to: string;
  name: string;
  detail: string;
  action?: ReactNode;
}) {
  return (
    <li className="cat-person">
      {person ? (
        <Avatar person={{
          username: person.username,
          display_name: person.display_name ?? '',
          avatar_url: person.avatar_url ?? null,
        }} />
      ) : (
        <span className="cat-avatar" aria-hidden="true"><Icon name={icon ?? 'user'} width="18" height="18" /></span>
      )}
      <span className="cat-person-main">
        <Link className="cat-song-title" to={to}>{name}</Link>
        <span className="cat-muted">{detail}</span>
      </span>
      {action}
    </li>
  );
}
