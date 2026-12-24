// Owner: A (Şevval). Album page (WBS-7.2, FR-20): album details and its track list.
// Contributor: B (Lara Doğan). Album playback integration (WBS-8.2).

import { Link, useParams } from 'react-router-dom';
import { paths } from '../../app/paths';
import { catalogueApi } from './api';
import type { AlbumDetail } from './api';
import { releaseYear, totalLength } from './format';
import {
  ArtistLink, Cover, EmptyState, ErrorState, LoadingState, SongList, SongRow,
} from './shared';
import { useLoad } from './useLoad';
import './catalogue.css';

import { usePersonalPlayback } from '../player/usePersonalPlayback';
import { SaveAlbumButton } from '../library/SaveButton';
import { AddAlbumToPlaylist } from '../playlists/AddToPlaylist';
import { Icon } from '../../components/Icon';
import '../player/player.css';

export function AlbumPage() {
  const { albumId = '' } = useParams();
  const validId = /^\d+$/.test(albumId);

  const [state, retry] = useLoad(
    () => (validId ? catalogueApi.album(albumId) : Promise.reject(new Error('Invalid id'))),
    albumId,
  );

  if (!validId) return <AlbumNotFound />;
  if (state.status === 'loading') {
    return <section className="page-container cat-page"><LoadingState label="Loading album…" /></section>;
  }
  if (state.status === 'error') {
    return state.notFound
      ? <AlbumNotFound />
      : (
        <section className="page-container cat-page" aria-label="Album">
          <h1 className="cat-visually-hidden">Album</h1>
          <ErrorState message="We couldn't load this album." onRetry={retry} />
        </section>
      );
  }
  return <Album album={state.data} />;
}

function AlbumNotFound() {
  return (
    <section className="page-container cat-page" aria-label="Album not found">
      <h1 className="page-heading">Album not found</h1>
      <p className="page-lede">This album doesn't exist or was removed.</p>
      <Link className="text-link" to={`${paths.catalogue}?view=albums`}>Browse albums</Link>
    </section>
  );
}

function Album({ album }: { album: AlbumDetail }) {
  const { player, currentId } = usePersonalPlayback();
  const year = releaseYear(album.release_date);
  const songs = album.songs;
  const length = totalLength(
    songs.map((song) => song.duration_seconds)
  );

  // Songs without a cover of their own play with the album's (player bar and queue).
  const playableSongs = songs
    .filter((song) => song.is_published)
    .map((song) => ({ ...song, cover: song.cover ?? album.cover }));
  const current = playableSongs.some((song) => song.id === currentId);
  const playing = current && player.status === 'playing';
  const loading = current && player.status === 'loading';
  const playLabel = playing ? 'Pause' : 'Play';
  return (
    <section className="page-container cat-page" aria-label={album.title}>
      <div className="cat-hero">
        <Cover src={album.cover} seed={album.id} alt={`Cover of ${album.title}`} icon="disc" size="xl" />
        <div className="cat-hero-main">
          <h1 className="page-heading cat-hero-title">{album.title}</h1>
          <p className="cat-hero-meta">
            <ArtistLink artist={album.artist} />
            {[
              year,
              `${songs.length} ${songs.length === 1 ? 'song' : 'songs'}`,
              length,
            ].filter(Boolean).map((part) => (
              <span key={part}><span aria-hidden="true"> · </span>{part}</span>
            ))}
          </p>
          {album.description && <p className="cat-description">{album.description}</p>}
          <div className="cat-hero-actions">
            <button
              type="button"
              className="round-button round-button-play"
              disabled={playableSongs.length === 0 || loading}
              aria-busy={loading || undefined}
              onClick={() => {
                if (playing) player.pause();
                else if (current) player.play();
                else player.playTracks(playableSongs);
              }}
              aria-label={`${playLabel} album`}
              data-tooltip={loading ? 'Loading…' : undefined}
            >
              <Icon name={playing ? 'pause' : 'play'} className={`icon-filled${playing ? ' track-action-pause' : ''}`} />
            </button>

            <button
              type="button"
              className="round-button"
              disabled={playableSongs.length === 0}
              onClick={() => player.enqueue(playableSongs)}
              aria-label="Add album to queue"
              data-tooltip="Add to queue"
            >
              <Icon name="queue" />
            </button>

            <AddAlbumToPlaylist
              albumId={album.id}
              disabled={playableSongs.length === 0}
              className="round-button"
              icon={<Icon name="playlist-add" />}
              tooltip="Add every song of the album to one of your playlists"
            />
            <SaveAlbumButton albumId={album.id} />
          </div>
        </div>
      </div>

      {songs.length === 0 ? (
        <EmptyState>This album has no published songs yet.</EmptyState>
      ) : (
        <SongList label="Tracks">
          {songs.map((song, position) => (
            <SongRow key={song.id} song={song} index={song.track_number ?? position + 1} showAlbum={false} coverFallback={album.cover} />
          ))}
        </SongList>
      )}
    </section>
  );
}
