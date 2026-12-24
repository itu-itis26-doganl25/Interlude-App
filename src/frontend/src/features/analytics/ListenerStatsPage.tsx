// Owner: E (Efe). "Your stats" (WBS-12.2): the signed-in user's own listening, never anyone else's.

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { links, paths } from '../../app/paths';
import { ArtistLink, Cover, CoverLink, EmptyState, ErrorState, LoadingState } from '../catalogue/shared';
import { useLoad } from '../catalogue/useLoad';
import '../catalogue/catalogue.css';
import { analyticsApi } from './api';
import type { ListenerStats } from './api';
import { formatCount, formatDay, formatListeningTime } from './format';
import { RangeFilter } from './RangeFilter';
import { useRange } from './useRange';
import './analytics.css';

export function ListenerStatsPage() {
  const [range, setRange] = useRange();
  const [state, retry] = useLoad(() => analyticsApi.listenerStats(range), range);

  return (
    <section className="page-container analytics-page" aria-labelledby="listener-stats-title">
      <header className="analytics-header">
        <div>
          <h1 className="page-heading" id="listener-stats-title">Your stats</h1>
          <p className="page-lede">What you have been listening to. Only you can see this page.</p>
        </div>
        <RangeFilter value={range} onChange={setRange} />
      </header>

      {state.status === 'loading' && <LoadingState label="Loading your stats..." />}
      {state.status === 'error' && <ErrorState message={state.message} onRetry={retry} />}
      {state.status === 'ready' && (
        <div className="cat-results" aria-busy={state.refreshing}>
          <StatsContent stats={state.data} />
        </div>
      )}
    </section>
  );
}

function StatsContent({ stats }: { stats: ListenerStats }) {
  return (
    <>
      <p className="cat-count">{formatDay(stats.range.start)} – {formatDay(stats.range.end)}</p>
      <dl className="metric-grid metric-grid-joined">
        <div className="metric-card">
          <dt>Plays</dt>
          <dd className="metric-value">{formatCount(stats.plays)}</dd>
        </div>
        <div className="metric-card">
          <dt>Listening time</dt>
          <dd className="metric-value">{formatListeningTime(stats.listening_seconds)}</dd>
        </div>
      </dl>

      {stats.plays === 0 ? (
        <div className="analytics-section">
          <EmptyState>
            No plays in this period. A song counts once you finish it or listen for 30 seconds.{' '}
            <Link className="text-link" to={paths.catalogue}>Find something to play</Link>
          </EmptyState>
        </div>
      ) : (
        <div className="top-lists">
          <TopList title="Top songs" empty="No songs in this period.">
            {stats.top_songs.map(({ song, plays }) => (
              <TopRow key={song.id} plays={plays} cover={<CoverLink to={links.track(String(song.id))}><Cover src={song.cover} seed={song.id} size="sm" /></CoverLink>}>
                <Link className="cat-song-title" to={links.track(String(song.id))} title={song.title}>{song.title}</Link>
                <ArtistLink artist={song.artist} />
              </TopRow>
            ))}
          </TopList>
          <TopList title="Top artists" empty="No artists in this period.">
            {stats.top_artists.map(({ artist, plays }) => (
              <TopRow key={artist.id} plays={plays}>
                <Link className="cat-song-title" to={links.musician(String(artist.id))}>
                  {artist.display_name || artist.username}
                </Link>
              </TopRow>
            ))}
          </TopList>
          <TopList title="Top albums" empty="None of these plays are from an album.">
            {stats.top_albums.map(({ album, plays }) => (
              <TopRow key={album.id} plays={plays} cover={<CoverLink to={links.album(String(album.id))}><Cover src={album.cover} seed={album.id} icon="disc" size="sm" /></CoverLink>}>
                <Link className="cat-song-title" to={links.album(String(album.id))}>{album.title}</Link>
                <ArtistLink artist={album.artist} />
              </TopRow>
            ))}
          </TopList>
          <TopList title="Top genres" empty="None of these songs have a genre.">
            {stats.top_genres.map(({ name, plays }) => (
              <TopRow key={name} plays={plays}>
                <Link className="cat-song-title" to={links.genre(name)}>{name}</Link>
              </TopRow>
            ))}
          </TopList>
        </div>
      )}
    </>
  );
}

function TopList({ title, empty, children }: { title: string; empty: string; children: ReactNode[] }) {
  return (
    <section className="top-list">
      <h2>{title}</h2>
      {children.length > 0
        ? <ol aria-label={title}>{children}</ol>
        : <p className="cat-muted">{empty}</p>}
    </section>
  );
}

function TopRow({ plays, cover, children }: { plays: number; cover?: ReactNode; children: ReactNode }) {
  return (
    <li>
      {cover}
      <div className="top-list-name">{children}</div>
      <span className="top-list-plays">{formatCount(plays)} {plays === 1 ? 'play' : 'plays'}</span>
    </li>
  );
}
