// "My library": your playlists, saved albums and saved playlists in one grid.
// Your own playlists come first; saved items follow, newest save first.
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { links, paths } from '../../app/paths';
import { Icon } from '../../components/Icon';
import { playlistErrorMessage } from '../playlists/api';
import type { Playlist } from '../playlists/api';
import '../playlists/playlists.css';
import { libraryApi, OVERVIEW_LIMIT } from './api';
import type { LibraryOverview, SavedAlbum, SavedPlaylist } from './api';

type Entry =
  | { kind: 'liked'; key: string; count: number }
  | { kind: 'own'; key: string; playlist: Playlist }
  | { kind: 'saved-playlist'; key: string; savedAt: string; playlist: SavedPlaylist }
  | { kind: 'album'; key: string; savedAt: string; album: SavedAlbum };

/**
 * Liked songs first, then own playlists in their order, then saved albums and
 * playlists, newest save first.
 */
function libraryEntries(overview: LibraryOverview): Entry[] {
  const liked: Entry = { kind: 'liked', key: 'liked', count: overview.liked_songs.count };
  const own: Entry[] = overview.playlists.results.map((playlist) => ({
    kind: 'own', key: `own-${playlist.id}`, playlist,
  }));
  const saved: Extract<Entry, { savedAt: string }>[] = [
    ...overview.saved_albums.results.map((album) => ({
      kind: 'album' as const, key: `album-${album.id}`, savedAt: album.saved_at, album,
    })),
    ...overview.saved_playlists.results.map((playlist) => ({
      kind: 'saved-playlist' as const, key: `saved-${playlist.id}`, savedAt: playlist.saved_at, playlist,
    })),
  ];
  saved.sort((a, b) => b.savedAt.localeCompare(a.savedAt));
  return [liked, ...own, ...saved];
}

type Filter = 'all' | 'playlists' | 'albums' | 'saved';

const FILTERS: { value: Filter; label: string; empty: string }[] = [
  { value: 'all', label: 'All', empty: '' },
  { value: 'playlists', label: 'Playlists', empty: 'No playlists yet.' },
  { value: 'albums', label: 'Albums', empty: 'No saved albums yet. Open an album and choose “Save to my library”.' },
  { value: 'saved', label: 'Saved', empty: 'Nothing saved yet. Save albums or other people’s playlists to see them here.' },
];

/** Playlists: liked songs, yours and saved ones. Albums: saved albums. Saved: everything you saved. */
function matches(entry: Entry, filter: Filter): boolean {
  switch (filter) {
    case 'playlists': return entry.kind !== 'album';
    case 'albums': return entry.kind === 'album';
    case 'saved': return entry.kind === 'album' || entry.kind === 'saved-playlist';
    default: return true;
  }
}

function songs(count: number) {
  return `${count} ${count === 1 ? 'song' : 'songs'}`;
}

function visibility(playlist: Playlist) {
  if (playlist.is_displayed) return 'Public · on your profile';
  return playlist.is_public ? 'Public' : 'Private';
}

/** Album cover, or the disc icon when there is none or it fails to load. */
function AlbumArt({ src }: { src: string | null }) {
  const [failed, setFailed] = useState(false);
  return (
    <span className="playlist-art" aria-hidden="true">
      {src && !failed
        ? <img src={src} alt="" loading="lazy" onError={() => setFailed(true)} />
        : <Icon name="disc" />}
    </span>
  );
}

function Card({ entry }: { entry: Entry }) {
  if (entry.kind === 'liked') {
    return (
      <Link className="playlist-card" to={paths.likedSongs}>
        <span className="playlist-art playlist-art-liked" aria-hidden="true">♥</span>
        <h3>Liked songs</h3>
        <p>Playlist · {songs(entry.count)}</p>
        <span className="playlist-visibility">Private</span>
      </Link>
    );
  }
  if (entry.kind === 'album') {
    const { album } = entry;
    return (
      <Link className="playlist-card" to={links.album(String(album.id))}>
        <AlbumArt src={album.cover} />
        <h3>{album.title}</h3>
        <p>Album · {album.artist.username}</p>
        <span className="playlist-visibility">{songs(album.song_count)}</span>
      </Link>
    );
  }
  const { playlist } = entry;
  return (
    <Link className="playlist-card" to={links.playlist(String(playlist.id))}>
      <span className="playlist-art" aria-hidden="true">♫</span>
      <h3>{playlist.name}</h3>
      <p>
        {entry.kind === 'own'
          ? `Playlist · ${songs(playlist.item_count)}`
          : `Playlist · by ${playlist.owner.username}`}
      </p>
      <span className="playlist-visibility">
        {entry.kind === 'own' ? visibility(playlist) : songs(playlist.item_count)}
      </span>
    </Link>
  );
}

export function LibraryGrid() {
  const [overview, setOverview] = useState<LibraryOverview | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('all');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    libraryApi.overview()
      .then((result) => {
        if (active) setOverview(result);
      })
      .catch((err: unknown) => {
        if (active) setError(playlistErrorMessage(err));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [revision]);

  const allEntries = overview ? libraryEntries(overview) : [];
  const entries = allEntries.filter((entry) => matches(entry, filter));
  const emptyText = FILTERS.find((option) => option.value === filter)?.empty;
  const truncated = overview !== null && [
    overview.playlists, overview.saved_albums, overview.saved_playlists,
  ].some((section) => section.count > section.results.length);

  return (
    <section aria-label="Playlists and albums">
      <div className="playlist-section-heading">
        <div className="playlist-filter-chips" role="group" aria-label="Show in your library">
          {FILTERS.map((option) => (
            <button
              key={option.value}
              type="button"
              className={`playlist-filter-chip${filter === option.value ? ' playlist-filter-chip-on' : ''}`}
              aria-pressed={filter === option.value}
              onClick={() => setFilter(option.value)}
            >
              {option.label}
            </button>
          ))}
        </div>
        <button
          className="playlist-button"
          type="button"
          disabled={loading}
          onClick={() => setRevision((value) => value + 1)}
        >
          Refresh
        </button>
      </div>

      {loading ? (
        <p role="status">Loading your library...</p>
      ) : error ? (
        <div className="playlist-panel" role="alert">
          <p>{error}</p>
          <button className="playlist-button" onClick={() => setRevision((value) => value + 1)}>
            Try again
          </button>
        </div>
      ) : (
        <>
          {entries.length > 0 ? (
            <ul className="playlist-grid playlist-library-grid" aria-label="Your library">
              {entries.map((entry) => (
                <li key={entry.key}><Card entry={entry} /></li>
              ))}
            </ul>
          ) : (
            <p className="playlist-library-note">{emptyText}</p>
          )}
          {truncated && (
            <p className="playlist-library-note">
              Showing up to {OVERVIEW_LIMIT} of each: your newest playlists, saved albums and saved playlists.
            </p>
          )}
          {filter === 'all' && allEntries.length === 1 && (
            <p className="playlist-library-note">
              Choose “New playlist” to make one, or open an album or someone else's playlist
              and choose “Save to my library”.
            </p>
          )}
        </>
      )}
    </section>
  );
}
