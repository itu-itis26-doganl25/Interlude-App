// Owner: A (Şevval). Building blocks shared by the catalogue pages (WBS-7.2).

import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { links } from '../../app/paths';
import { Icon } from '../../components/Icon';
import type { IconName } from '../../components/Icon';
import type { Artist } from './api';
import { formatDuration, releaseYear } from './format';

export function Cover({ src, alt = '', icon = 'music', size = 'md' }: {
  src: string | null;
  alt?: string;
  icon?: IconName;
  size?: 'sm' | 'md' | 'lg' | 'xl';
}) {
  return (
    <span className={`cat-cover cat-cover-${size}`}>
      {src ? <img src={src} alt={alt} loading="lazy" /> : <Icon name={icon} aria-hidden="true" />}
    </span>
  );
}

export function ArtistLink({ artist }: { artist: Artist }) {
  return <Link className="cat-artist" to={links.musician(String(artist.id))}>{artist.username}</Link>;
}

export interface SongRowData {
  id: number;
  title: string;
  artist: Artist;
  album: number | null;
  album_title: string | null;
  genre: string;
  cover: string | null;
  duration_seconds: number | null;
  track_number?: number | null;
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
        <Link className="cat-song-title" to={links.track(String(song.id))}>{song.title}</Link>
        <ArtistLink artist={song.artist} />
      </div>
      {showAlbum && (
        <span className="cat-song-album">
          {song.album && song.album_title
            ? <Link to={links.album(String(song.album))}>{song.album_title}</Link>
            : <span className="cat-muted">Single</span>}
        </span>
      )}
      <span className="cat-song-genre">{song.genre}</span>
      <span className="cat-song-duration">{formatDuration(song.duration_seconds)}</span>
    </li>
  );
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
