// Owner: A (Şevval). Studio: a musician's own songs (drafts included) and albums,
// with upload, edit, publish / unpublish and delete (WBS-6.1, using WBS-5.1).
import { useEffect, useState } from 'react';
import { Link, useLocation, useSearchParams } from 'react-router-dom';
import { links, paths } from '../../app/paths';
import { Icon } from '../../components/Icon';
import type { Album } from '../catalogue/api';
import { formatDuration, releaseYear } from '../catalogue/format';
import { Cover, CoverLink } from '../catalogue/shared';
import '../catalogue/catalogue.css';
import { ConfirmDialog } from '../playlists/PlaylistDialogs';
import { AlbumDialog } from './AlbumDialog';
import { studioApi, studioErrorMessage } from './api';
import type { StudioSong } from './api';
import './studio.css';

type Tab = 'songs' | 'albums';
type Pending =
  | { kind: 'delete-song'; song: StudioSong }
  | { kind: 'delete-album'; album: Album }
  | { kind: 'edit-album'; album: Album }
  | { kind: 'new-album' };

const songs = (n: number) => `${n} ${n === 1 ? 'song' : 'songs'}`;

export function StudioPage() {
  const location = useLocation();
  const [params, setParams] = useSearchParams();
  const tab: Tab = params.get('tab') === 'albums' ? 'albums' : 'songs';
  // A message from the upload / edit page ("Uploaded ...").
  const [notice, setNotice] = useState<string>(
    (location.state as { notice?: string } | null)?.notice ?? '',
  );
  const [pending, setPending] = useState<Pending | null>(null);
  // Bumped to reload both lists (an album change shows on the songs too).
  const [revision, setRevision] = useState(0);

  function reloadAll(message?: string) {
    setPending(null);
    if (message) setNotice(message);
    setRevision((n) => n + 1);
  }

  return (
    <section className="page-container studio-page" aria-label="Studio">
      <header className="studio-header">
        <div>
          <h1 className="page-heading">Studio</h1>
          <p className="page-lede">Upload songs, make albums and choose what is published.</p>
        </div>
        <div className="studio-actions">
          <button
            type="button"
            className="round-button"
            aria-label="New album"
            data-tooltip="New album"
            onClick={() => setPending({ kind: 'new-album' })}
          >
            <Icon name="disc" />
          </button>
          <Link
            className="round-button round-button-primary round-button-tip-end"
            to={paths.studioUpload}
            aria-label="Upload a song"
            data-tooltip="Upload a song"
          >
            <Icon name="upload" />
          </Link>
        </div>
      </header>

      {notice && (
        <p className="studio-notice" role="status">
          {notice}
          <button type="button" aria-label="Dismiss" onClick={() => setNotice('')}>×</button>
        </p>
      )}

      <div className="cat-tabs" role="tablist" aria-label="Studio view">
        {(['songs', 'albums'] as const).map((value) => (
          <button
            key={value}
            type="button"
            role="tab"
            aria-selected={tab === value}
            className={`cat-tab${tab === value ? ' cat-tab-active' : ''}`}
            onClick={() => setParams(value === 'songs' ? {} : { tab: value }, { replace: true })}
          >
            {value === 'songs' ? 'Songs' : 'Albums'}
          </button>
        ))}
      </div>

      {tab === 'songs'
        ? <SongList key={revision} onDelete={(song) => setPending({ kind: 'delete-song', song })} />
        : (
          <AlbumList
            key={revision}
            onEdit={(album) => setPending({ kind: 'edit-album', album })}
            onDelete={(album) => setPending({ kind: 'delete-album', album })}
          />
        )}

      {pending?.kind === 'delete-song' && (
        <ConfirmDialog
          title="Delete song?"
          message={`“${pending.song.title}” and its files will be deleted permanently. This can't be undone.`}
          confirmLabel="Delete"
          busyLabel="Deleting..."
          onConfirm={async () => {
            await studioApi.deleteSong(pending.song.id);
            reloadAll(`Deleted “${pending.song.title}”.`);
          }}
          onClose={() => setPending(null)}
        />
      )}
      {pending?.kind === 'delete-album' && (
        <ConfirmDialog
          title="Delete album?"
          message={`“${pending.album.title}” will be deleted. Its songs are kept as singles.`}
          confirmLabel="Delete"
          busyLabel="Deleting..."
          onConfirm={async () => {
            await studioApi.deleteAlbum(pending.album.id);
            reloadAll(`Deleted the album “${pending.album.title}”.`);
          }}
          onClose={() => setPending(null)}
        />
      )}
      {(pending?.kind === 'edit-album' || pending?.kind === 'new-album') && (
        <AlbumDialog
          album={pending.kind === 'edit-album' ? pending.album : undefined}
          onSaved={(album) => {
            reloadAll(pending.kind === 'new-album'
              ? `Created the album “${album.title}”. Add songs to it when you upload or edit them.`
              : `Saved “${album.title}”.`);
            if (pending.kind === 'new-album') setParams({ tab: 'albums' }, { replace: true });
          }}
          onClose={() => setPending(null)}
        />
      )}
    </section>
  );
}

function SongList({ onDelete }: { onDelete: (song: StudioSong) => void }) {
  const [items, setItems] = useState<StudioSong[]>([]);
  const [count, setCount] = useState(0);
  const [page, setPage] = useState(1);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);
  const [toggling, setToggling] = useState<number | null>(null);
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    studioApi.mySongs(page)
      .then((result) => {
        if (!active) return;
        // Page 1 replaces the list; later pages ("Show more") add to it.
        setItems((current) => {
          if (page === 1) return result.results;
          const known = new Set(current.map((song) => song.id));
          return [...current, ...result.results.filter((song) => !known.has(song.id))];
        });
        setCount(result.count);
      })
      .catch((err: unknown) => {
        if (active) setError(studioErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, attempt]);

  async function togglePublished(song: StudioSong) {
    if (toggling !== null) return;
    setToggling(song.id);
    setActionError('');
    try {
      const saved = await studioApi.setPublished(song.id, !song.is_published);
      setItems((current) => current.map((item) => (item.id === song.id ? { ...item, ...saved } : item)));
    } catch (err) {
      setActionError(
        !song.is_published && !song.rights_confirmed
          ? `Before publishing “${song.title}”, edit it and confirm you hold the rights.`
          : studioErrorMessage(err),
      );
    } finally {
      setToggling(null);
    }
  }

  if (loading && items.length === 0) return <p role="status">Loading your songs...</p>;
  if (error && items.length === 0) {
    return (
      <div className="playlist-panel" role="alert">
        <p>{error}</p>
        <button type="button" className="playlist-button" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </button>
      </div>
    );
  }
  if (items.length === 0) {
    return (
      <div className="playlist-panel studio-empty">
        <h2>No songs yet</h2>
        <p>Upload your first song. You can keep it as a draft until it is ready.</p>
        <Link className="playlist-button playlist-button-primary" to={paths.studioUpload}>Upload a song</Link>
      </div>
    );
  }

  return (
    <>
      {actionError && <p className="studio-form-error" role="alert">{actionError}</p>}
      <ol className="studio-list" aria-label="Your songs">
        {items.map((song) => (
          <li className="studio-row" key={song.id}>
            <CoverLink to={links.track(String(song.id))}>
              <Cover src={song.cover} seed={song.id} size="sm" />
            </CoverLink>
            <div className="studio-row-main">
              <Link className="studio-row-title" to={links.track(String(song.id))} title={song.title}>{song.title}</Link>
              <span className="cat-muted">
                {[song.album_title ?? 'Single', song.genres.join(', '), formatDuration(song.duration_seconds)]
                  .filter(Boolean).join(' · ')}
              </span>
            </div>
            <span className={`studio-status${song.is_published ? ' studio-status-on' : ''}`}>
              {song.is_published ? 'Published' : 'Draft'}
            </span>
            <div className="studio-row-actions">
              <button
                type="button"
                className="round-button round-button-sm"
                aria-label={`${song.is_published ? 'Unpublish' : 'Publish'} ${song.title}`}
                aria-pressed={song.is_published}
                data-tooltip={song.is_published
                  ? 'Unpublish'
                  : 'Publish'}
                disabled={toggling !== null}
                onClick={() => void togglePublished(song)}
              >
                <Icon name="globe" />
              </button>
              <Link
                className="round-button round-button-sm"
                to={links.studioEditSong(String(song.id))}
                aria-label={`Edit ${song.title}`}
                data-tooltip="Edit"
              >
                <Icon name="edit" />
              </Link>
              <button
                type="button"
                className="round-button round-button-sm round-button-remove"
                aria-label={`Delete ${song.title}`}
                data-tooltip="Delete"
                onClick={() => onDelete(song)}
              >
                <Icon name="trash" />
              </button>
            </div>
          </li>
        ))}
      </ol>
      {error && <p className="studio-form-error" role="alert">{error}</p>}
      {items.length < count && (
        <div className="playlist-show-more">
          <button
            type="button"
            className="playlist-button"
            disabled={loading}
            onClick={() => setPage((n) => n + 1)}
          >
            {loading ? 'Loading...' : 'Show more'}
          </button>
        </div>
      )}
    </>
  );
}

function AlbumList({ onEdit, onDelete }: {
  onEdit: (album: Album) => void;
  onDelete: (album: Album) => void;
}) {
  const [albums, setAlbums] = useState<Album[] | null>(null);
  const [error, setError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setError('');
    studioApi.myAlbums()
      .then((result) => {
        if (active) setAlbums(result.results);
      })
      .catch((err: unknown) => {
        if (active) setError(studioErrorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [attempt]);

  if (error) {
    return (
      <div className="playlist-panel" role="alert">
        <p>{error}</p>
        <button type="button" className="playlist-button" onClick={() => setAttempt((n) => n + 1)}>
          Try again
        </button>
      </div>
    );
  }
  if (!albums) return <p role="status">Loading your albums...</p>;
  if (albums.length === 0) {
    return (
      <div className="playlist-panel studio-empty">
        <h2>No albums yet</h2>
        <p>Make an album, then choose it when you upload or edit a song.</p>
      </div>
    );
  }

  return (
    <ul className="studio-albums" aria-label="Your albums">
      {albums.map((album) => {
        const year = releaseYear(album.release_date);
        return (
          <li className="studio-album" key={album.id}>
            <CoverLink to={links.album(String(album.id))}>
              <Cover src={album.cover} seed={album.id} icon="disc" size="lg" />
            </CoverLink>
            <Link className="cat-album-title" to={links.album(String(album.id))}>{album.title}</Link>
            <span className="cat-muted">
              {songs(album.song_count)} published{year ? ` · ${year}` : ''}
            </span>
            <div className="studio-row-actions">
              <button
                type="button"
                className="round-button round-button-sm"
                aria-label={`Edit ${album.title}`}
                data-tooltip="Edit"
                onClick={() => onEdit(album)}
              >
                <Icon name="edit" />
              </button>
              <button
                type="button"
                className="round-button round-button-sm round-button-remove"
                aria-label={`Delete ${album.title}`}
                data-tooltip="Delete"
                onClick={() => onDelete(album)}
              >
                <Icon name="trash" />
              </button>
            </div>
          </li>
        );
      })}
    </ul>
  );
}
