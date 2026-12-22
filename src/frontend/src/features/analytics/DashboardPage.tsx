// Owner: E (Efe). Musician dashboard (WBS-13.1, FR-37, FR-38): own aggregates only (FR-39).

import { Link } from 'react-router-dom';
import { links, paths } from '../../app/paths';
import { EmptyState, ErrorState, LoadingState } from '../catalogue/shared';
import { useLoad } from '../catalogue/useLoad';
import '../catalogue/catalogue.css';
import { analyticsApi } from './api';
import type { DashboardData, RateMetric, TrackStats } from './api';
import { formatCount, formatDay } from './format';
import { PlaysChart } from './PlaysChart';
import { RangeFilter } from './RangeFilter';
import { useRange } from './useRange';
import './analytics.css';

export function DashboardPage() {
  const [range, setRange] = useRange();
  const [state, retry] = useLoad(() => analyticsApi.dashboard(range), range);

  return (
    <section className="page-container analytics-page" aria-labelledby="dashboard-title">
      <header className="analytics-header">
        <div>
          <h1 className="page-heading" id="dashboard-title">Musician dashboard</h1>
          <p className="page-lede">See how your music is heard. Figures are totals; listeners stay anonymous.</p>
        </div>
        <RangeFilter value={range} onChange={setRange} />
      </header>

      {state.status === 'loading' && <LoadingState label="Loading your dashboard..." />}
      {state.status === 'error' && <ErrorState message={state.message} onRetry={retry} />}
      {state.status === 'ready' && (
        <div className="cat-results" aria-busy={state.refreshing}>
          <DashboardContent data={state.data} />
        </div>
      )}
    </section>
  );
}

function DashboardContent({ data: { figures, stats } }: { data: DashboardData }) {
  const days = parseInt(figures.range.name, 10);
  return (
    <>
      <p className="cat-count">
        {formatDay(figures.range.start)} – {formatDay(figures.range.end)}, compared with the {days} days before
      </p>
      <dl className="metric-grid">
        <MetricCard label="Plays" metric={figures.plays} />
        <MetricCard label="Unique listeners" metric={figures.unique_listeners} />
        <MetricCard label="Likes" metric={figures.likes} />
        <MetricCard label="New followers" metric={figures.new_followers} />
        <MetricCard label="Skip rate" metric={figures.skip_rate} rate lowerIsBetter />
      </dl>

      <section className="analytics-section" aria-labelledby="dashboard-plays-title">
        <h2 id="dashboard-plays-title">Plays over time</h2>
        <PlaysChart points={stats.plays_over_time} />
      </section>

      <section className="analytics-section" aria-labelledby="dashboard-tracks-title">
        <h2 id="dashboard-tracks-title">Your tracks</h2>
        {stats.tracks.length === 0 ? (
          <EmptyState>
            You have no songs yet. <Link className="text-link" to={paths.studioUpload}>Upload a song</Link>
          </EmptyState>
        ) : (
          <TrackTable tracks={stats.tracks} />
        )}
      </section>
    </>
  );
}

function MetricCard({ label, metric: { value, previous }, rate = false, lowerIsBetter = false }: {
  label: string;
  metric: RateMetric;
  rate?: boolean;
  lowerIsBetter?: boolean;
}) {
  return (
    <div className="metric-card">
      <dt>{label}</dt>
      <dd className="metric-value">{value === null ? '–' : `${formatCount(value)}${rate ? '%' : ''}`}</dd>
      {value !== null && previous !== null && (
        <Change change={value - previous} unit={rate ? ' pts' : ''} lowerIsBetter={lowerIsBetter} />
      )}
    </div>
  );
}

function Change({ change, unit, lowerIsBetter }: { change: number; unit: string; lowerIsBetter: boolean }) {
  // Rates have one decimal; a plain subtraction would show 10.600000000000001.
  const size = Math.round(Math.abs(change) * 10) / 10;
  if (size === 0) return <dd className="metric-change">No change</dd>;
  const good = change > 0 !== lowerIsBetter;
  return (
    <dd className={`metric-change ${good ? 'metric-change-good' : 'metric-change-bad'}`}>
      <span aria-hidden="true">{change > 0 ? '▲' : '▼'}</span>
      {' '}{change > 0 ? '+' : '−'}{formatCount(size)}{unit}
    </dd>
  );
}

function TrackTable({ tracks }: { tracks: TrackStats[] }) {
  return (
    <div className="track-table-scroll">
      <table className="track-table">
        <thead>
          <tr>
            <th scope="col">#</th>
            <th scope="col">Track</th>
            <th scope="col">Plays</th>
            <th scope="col">Likes</th>
            <th scope="col">Skips</th>
          </tr>
        </thead>
        <tbody>
          {tracks.map((track, i) => (
            <tr key={track.song_id}>
              {/* Tracks without plays come last and are not ranked. */}
              <td>{track.plays > 0 ? i + 1 : '–'}</td>
              <th scope="row">
                <Link className="song-name" to={links.track(String(track.song_id))} title={track.title}>
                  {track.title}
                </Link>
              </th>
              <td>{formatCount(track.plays)}</td>
              <td>{formatCount(track.likes)}</td>
              <td>{formatCount(track.skips)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
