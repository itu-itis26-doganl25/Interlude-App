// Owner: A (Şevval). Building blocks shared by the catalogue pages (WBS-7.2).
// Contributor: B (Lara Doğan). Player and playlist integration (WBS-8.2, WBS-8.4).

import { useEffect, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { links } from '../../app/paths';
import { Icon } from '../../components/Icon';
import type { IconName } from '../../components/Icon';
import type { Artist } from './api';
import { formatDuration, releaseYear } from './format';
import { TrackActions } from '../player/TrackActions';
import { LikeHeart } from './LikeHeart';

export function Cover({ src, alt = '', icon = 'music', size = 'md' }: {
  src: string | null;
  alt?: string;
  icon?: IconName;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  // A cover that can't be loaded (expired link, storage down) falls back to the icon.
  const [failedSrc, setFailedSrc] = useState<string | null>(null);
  const showImage = src && src !== failedSrc;
  return (
    <span className={`cat-cover cat-cover-${size}`}>
      {showImage
        ? <img src={src} alt={alt} loading="lazy" onError={() => setFailedSrc(src)} />
        : <Icon name={icon} aria-hidden="true" />}
    </span>
  );
}

export function ArtistLink({ artist }: { artist: Artist }) {
  return <Link className="cat-artist" to={links.musician(String(artist.id))}>{artist.username}</Link>;
}

/** A song's genres, comma separated, each opening the catalogue filtered by it. */
export function GenreLinks({ genres }: { genres: string[] }) {
  return genres.map((name, i) => (
    <span key={name}>
      {i > 0 && ', '}
      <Link className="cat-genre-link" to={links.genre(name)}>{name}</Link>
    </span>
  ));
}

export interface SongRowData {
  id: number;
  title: string;
  artist: Artist;
  album: number | null;
  album_title: string | null;
  genres: string[];
  cover: string | null;
  duration_seconds: number | null;
  track_number?: number | null;
  /** Only full song objects have it; false marks the owner's draft. */
  is_published?: boolean;
  /** Whether the user likes it; when present, the row shows a heart. */
  is_liked?: boolean;
}

/** One song in a list. `index` shows a number (album track or position) instead of the cover. */
export function SongRow({ song, index, showAlbum = true }: {
  song: SongRowData;
  index?: number;
  showAlbum?: boolean;
}) {
  return (
    <li className="cat-song-row">
      {index !== undefined
        ? <span className="cat-song-index">{index}</span>
        : <Cover src={song.cover} size="sm" />}

      <div className="cat-song-main">
        <span className="cat-song-title-line">
          <Link
            className="cat-song-title"
            to={links.track(String(song.id))}
          >
            {song.title}
          </Link>

          {song.is_published === false && (
            <span className="cat-draft-tag cat-draft-tag-sm">
              Draft
            </span>
          )}
        </span>

        <ArtistLink artist={song.artist} />
      </div>

      {showAlbum && (
        <span className="cat-song-album">
          {song.album && song.album_title
            ? <Link to={links.album(String(song.album))}>
                {song.album_title}
              </Link>
            : <span className="cat-muted">Single</span>}
        </span>
      )}

      <span className="cat-song-genre"><GenreLinks genres={song.genres} /></span>

      <span className="cat-song-end">
        {song.is_liked !== undefined && (
          <LikeHeart
            songId={song.id}
            title={song.title}
            liked={song.is_liked}
            disabled={song.is_published === false}
          />
        )}
        <span className="cat-song-duration">
          {formatDuration(song.duration_seconds)}
        </span>
      </span>

      <TrackActions
        track={song}
        disabled={song.is_published === false}
      />
    </li>
  );
}

/**
 * One song as a record in a crate: big cover with the play controls on it, then the
 * facts. Same links and figures as SongRow, so it can stand in for it in grids.
 */
export function SongTile({ song }: { song: SongRowData }) {
  const draft = song.is_published === false;
  return (
    <li className="cat-song-tile">
      <div className="cat-tile-art">
        <Cover src={song.cover} size="xl" />
        <TrackActions track={song} disabled={draft} />
      </div>
      <div className="cat-tile-body">
        <span className="cat-song-title-line">
          <Link className="cat-song-title" to={links.track(String(song.id))}>{song.title}</Link>
          {draft && <span className="cat-draft-tag cat-draft-tag-sm">Draft</span>}
        </span>
        <ArtistLink artist={song.artist} />
        <span className="cat-tile-meta">
          <span className="cat-song-album">
            {song.album && song.album_title
              ? <Link to={links.album(String(song.album))}>{song.album_title}</Link>
              : <span className="cat-muted">Single</span>}
          </span>
          <span className="cat-song-end">
            {song.is_liked !== undefined && (
              <LikeHeart songId={song.id} title={song.title} liked={song.is_liked} disabled={draft} />
            )}
            <span className="cat-song-duration">{formatDuration(song.duration_seconds)}</span>
          </span>
        </span>
        <span className="cat-song-genre"><GenreLinks genres={song.genres} /></span>
      </div>
    </li>
  );
}

/** Songs as a grid of covers (the catalogue's main view). */
export function SongGrid({ children, label }: { children: ReactNode; label: string }) {
  return <ol className="cat-song-grid" aria-label={label}>{children}</ol>;
}

export function SongList({ children, label }: { children: ReactNode; label: string }) {
  return <ol className="cat-song-list" aria-label={label}>{children}</ol>;
}

export function AlbumCard({ album }: {
  album: { id: number; title: string; artist: Artist; cover: string | null;
    release_date: string | null; song_count: number };
}) {
  const year = releaseYear(album.release_date);
  return (
    <article className="cat-album-card">
      <Cover src={album.cover} icon="disc" size="lg" />
      <Link className="cat-album-title" to={links.album(String(album.id))}>{album.title}</Link>
      <span className="cat-muted">
        {album.artist.username}{year ? ` · ${year}` : ''} · {album.song_count} {album.song_count === 1 ? 'song' : 'songs'}
      </span>
    </article>
  );
}

export function LoadingState({ label }: { label: string }) {
  return <p className="cat-state" role="status">{label}</p>;
}

export function ErrorState({ message, onRetry, retryLabel = 'Try again' }: {
  message: string;
  onRetry: () => void;
  retryLabel?: string;
}) {
  return (
    <div className="cat-state cat-state-error" role="alert">
      <p>{message}</p>
      <button className="button button-ghost" type="button" onClick={onRetry}>{retryLabel}</button>
    </div>
  );
}

export function EmptyState({ children }: { children: ReactNode }) {
  return <p className="cat-state cat-muted">{children}</p>;
}

export function Pager({ page, hasPrevious, hasNext, total, onPage }: {
  page: number;
  hasPrevious: boolean;
  hasNext: boolean;
  total: number;
  onPage: (page: number) => void;
}) {
  if (!hasPrevious && !hasNext) return null;
  return (
    <nav className="cat-pager" aria-label="Pages">
      <button className="button button-ghost" type="button" disabled={!hasPrevious}
        onClick={() => onPage(page - 1)}>Previous</button>
      <span>Page {page} of {total}</span>
      <button className="button button-ghost" type="button" disabled={!hasNext}
        onClick={() => onPage(page + 1)}>Next</button>
    </nav>
  );
}

/**
 * The end of an endless list: loads the next page when it scrolls near the screen.
 * Without IntersectionObserver, or after an error, a button does it instead.
 */
export function LoadMore({ hasNext, loading, error, onMore, label }: {
  hasNext: boolean; loading: boolean; error: boolean; onMore: () => void; label: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const canObserve = typeof IntersectionObserver !== 'undefined';
  useEffect(() => {
    const node = ref.current;
    if (!node || !canObserve || !hasNext || error) return;
    const observer = new IntersectionObserver(
      (entries) => { if (entries.some((entry) => entry.isIntersecting)) onMore(); },
      { rootMargin: '600px 0px' },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [canObserve, hasNext, error, onMore]);

  if (!hasNext) return null;
  return (
    <div className="cat-load-more" ref={ref}>
      {loading && <p role="status">Loading more {label}…</p>}
      {error && <p role="alert">Couldn't load more {label}.</p>}
      {(!canObserve || error) && !loading && (
        <button className="button button-ghost" type="button" onClick={onMore}>
          {error ? 'Try again' : 'Show more'}
        </button>
      )}
    </div>
  );
}
