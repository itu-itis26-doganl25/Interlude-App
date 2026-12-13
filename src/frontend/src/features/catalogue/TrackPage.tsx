// Owner: A (Şevval). Track page (WBS-7.2, FR-20): song details, likes, more by the artist.
// Contributor: B (Lara Doğan). Player and playlist integration (WBS-8.2, WBS-8.4).

import { Link, useParams } from 'react-router-dom';
import { links, paths } from '../../app/paths';
import { catalogueApi } from './api';
import type { Song } from './api';
import { formatDuration } from './format';
import { LikeButton } from './LikeButton';
import {
  ArtistLink, Cover, ErrorState, LoadingState, SongList, SongRow,
} from './shared';
import { useLoad } from './useLoad';
import './catalogue.css';

import { TrackActions } from '../player/TrackActions';

const MORE_BY_ARTIST = 5;

export function TrackPage() {
  const { trackId = '' } = useParams();
  const validId = /^\d+$/.test(trackId);

  const [state, retry] = useLoad(
    () => (validId ? catalogueApi.song(trackId) : Promise.reject(new NotFound())),
    trackId,
  );

  if (!validId) return <TrackNotFound />;
  if (state.status === 'loading') {
    return <section className="page-container cat-page"><LoadingState label="Loading track…" /></section>;
  }
  if (state.status === 'error') {
    return state.notFound
      ? <TrackNotFound />
      : (
        <section className="page-container cat-page" aria-label="Track">
          <h1 className="cat-visually-hidden">Track</h1>
          <ErrorState message="We couldn't load this track." onRetry={retry} />
        </section>
      );
  }
  return <Track song={state.data} />;
}

/** Thrown for ids that can't exist, so no request is sent for /tracks/abc. */
class NotFound extends Error {}

function TrackNotFound() {
  return (
    <section className="page-container cat-page" aria-label="Track not found">
      <div className="page-eyebrow"><span className="eyebrow-line" />SONG</div>
      <h1 className="page-heading">Track not found</h1>
      <p className="page-lede">This song doesn't exist, was removed, or hasn't been published yet.</p>
      <Link className="text-link" to={paths.catalogue}>Browse the catalogue</Link>
    </section>
  );
}

function Track({ song }: { song: Song }) {
  const added = new Date(song.created_at);

  return (
    <section className="page-container cat-page" aria-label={song.title}>
      <div className="cat-hero">
        <Cover src={song.cover} alt={`Cover of ${song.title}`} size="xl" />
        <div className="cat-hero-main">
          <div className="page-eyebrow"><span className="eyebrow-line" />SONG</div>
          {!song.is_published && (
            <span className="cat-draft-tag">Draft · only you can see this</span>
          )}
          <h1 className="page-heading cat-hero-title">{song.title}</h1>
          <p className="cat-hero-meta">
            <ArtistLink artist={song.artist} />
            {song.album && song.album_title && (
              <>
                <span aria-hidden="true"> · </span>
                <Link to={links.album(String(song.album))}>{song.album_title}</Link>
                {song.track_number && <span className="cat-muted"> (track {song.track_number})</span>}
              </>
            )}
          </p>
          <dl className="cat-facts">
            {song.genres.length > 0 && (
              <div>
                <dt>{song.genres.length === 1 ? 'Genre' : 'Genres'}</dt>
                <dd>{song.genres.join(', ')}</dd>
              </div>
            )}
            <div><dt>Length</dt><dd>{formatDuration(song.duration_seconds)}</dd></div>
            {!Number.isNaN(added.getTime()) && (
              <div><dt>Added</dt><dd>{added.toLocaleDateString(undefined, { year: 'numeric', month: 'long', day: 'numeric' })}</dd></div>
            )}
          </dl>
          <LikeButton
            key={song.id}
            songId={song.id}
            liked={song.is_liked}
            count={song.like_count}
            disabled={!song.is_published}
          />

          <div className="cat-hero-actions">
            <TrackActions
              key={song.id}
              track={song}
              disabled={!song.is_published}
              size="md"
            />
          </div>
        </div>
      </div>

      <MoreByArtist song={song} />
    </section>
  );
}

function MoreByArtist({ song }: { song: Song }) {
  const [state] = useLoad(
    () => catalogueApi.songs({ artist: song.artist.id, pageSize: MORE_BY_ARTIST + 1 }),
    String(song.id),
  );
  // Extra, so it stays quiet: nothing while loading, nothing if it fails.
  if (state.status !== 'ready') return null;
  const others = state.data.results.filter((other) => other.id !== song.id).slice(0, MORE_BY_ARTIST);
  if (others.length === 0) return null;

  return (
    <section className="cat-search-section cat-more" aria-label={`More by ${song.artist.username}`}>
      <header className="cat-section-header">
        <h2>More by {song.artist.username}</h2>
        {state.data.count > others.length + 1 && (
          <Link className="text-link" to={links.musician(String(song.artist.id))}>See artist</Link>
        )}
      </header>
      <SongList label={`More by ${song.artist.username}`}>
        {others.map((other) => <SongRow key={other.id} song={other} />)}
      </SongList>
    </section>
  );
}
