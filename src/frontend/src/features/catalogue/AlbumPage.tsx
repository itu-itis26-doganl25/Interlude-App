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

import { usePlayer } from '../player/PlayerContext';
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
      <div className="page-eyebrow"><span className="eyebrow-line" />ALBUM</div>
      <h1 className="page-heading">Album not found</h1>
      <p className="page-lede">This album doesn't exist or was removed.</p>
      <Link className="text-link" to={`${paths.catalogue}?view=albums`}>Browse albums</Link>
    </section>
  );
}

function Album({ album }: { album: AlbumDetail }) {
  const player = usePlayer();
  const year = releaseYear(album.release_date);
  const songs = album.songs;
  const length = totalLength(
    songs.map((song) => song.duration_seconds)
  );

  const playableSongs = songs.filter(
    (song) => song.is_published
  );
  return (
    <section className="page-container cat-page" aria-label={album.title}>
      <div className="cat-hero">
        <Cover src={album.cover} alt={`Cover of ${album.title}`} icon="disc" size="xl" />
        <div className="cat-hero-main">
          <div className="page-eyebrow"><span className="eyebrow-line" />ALBUM</div>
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
              className="cat-icon-button cat-icon-button-play"
              disabled={playableSongs.length === 0}
              onClick={() => player.playTracks(playableSongs)}
              aria-label="Play album"
              data-tooltip="Play the album from the first track"
            >
              <Icon name="play" className="cat-icon-filled" />
            </button>

            <button
              type="button"
              className="cat-icon-button"
              disabled={playableSongs.length === 0}
              onClick={() => player.enqueue(playableSongs)}
              aria-label="Add album to queue"
              data-tooltip="Add to queue: plays after the songs already queued"
            >
              <Icon name="queue" />
            </button>

            <AddAlbumToPlaylist
              albumId={album.id}
              disabled={playableSongs.length === 0}
              className="cat-icon-button"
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
            <SongRow key={song.id} song={song} index={song.track_number ?? position + 1} showAlbum={false} />
          ))}
        </SongList>
      )}
    </section>
  );
}
