// "My library": your playlists, saved albums and saved playlists in one grid.
// Your own playlists come first; saved items follow, newest save first.
import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { links, paths } from '../../app/paths';
import { Icon } from '../../components/Icon';
import { playlistApi, playlistErrorMessage } from '../playlists/api';
import type { Playlist } from '../playlists/api';
import { PlaylistCover } from '../playlists/PlaylistDialogs';
import '../playlists/playlists.css';
import { ALL_ABOUT_CREATOR, allAboutTitle } from '../profiles/allAbout';
import { LIBRARY_PAGE_SIZE, libraryApi } from './api';
import type { LibraryOverview, SavedAlbum, SavedArtistPlaylist, SavedPlaylist } from './api';
import { coverPlaceholderClass } from '../rooms/gradientCut';

type Entry =
  | { kind: 'liked'; key: string; count: number }
  | { kind: 'own'; key: string; playlist: Playlist }
  | { kind: 'saved-playlist'; key: string; savedAt: string; playlist: SavedPlaylist }
  | { kind: 'all-about'; key: string; savedAt: string; playlist: SavedArtistPlaylist }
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
    ...overview.saved_artist_playlists.results.map((playlist) => ({
      kind: 'all-about' as const, key: `all-about-${playlist.id}`, savedAt: playlist.saved_at, playlist,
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
    case 'saved': return 'savedAt' in entry;
    default: return true;
  }
}

type SectionKey = 'playlists' | 'saved_albums' | 'saved_playlists' | 'saved_artist_playlists';

/** The overview sections each filter shows (what "Show more" loads more of). */
const SECTIONS: Record<Filter, SectionKey[]> = {
  all: ['playlists', 'saved_albums', 'saved_playlists', 'saved_artist_playlists'],
  playlists: ['playlists', 'saved_playlists', 'saved_artist_playlists'],
  albums: ['saved_albums'],
  saved: ['saved_albums', 'saved_playlists', 'saved_artist_playlists'],
};

const hasMore = (overview: LibraryOverview, key: SectionKey) =>
  overview[key].count > overview[key].results.length;

/** Adds a page to a section, leaving out items it already has (the list may have changed meanwhile). */
function extend<T extends { id: number }>(
  section: { count: number; results: T[] },
  page: { count: number; results: T[] },
) {
  const known = new Set(section.results.map((item) => item.id));
  return {
    count: page.count,
    results: [...section.results, ...page.results.filter((item) => !known.has(item.id))],
  };
}

function songs(count: number) {
  return `${count} ${count === 1 ? 'song' : 'songs'}`;
}

function visibility(playlist: Playlist) {
  if (playlist.is_displayed) return 'Public · on your profile';
  return playlist.is_public ? 'Public' : 'Private';
}

/** Album cover, or the disc icon when there is none or it fails to load. */
function AlbumArt({ src, id }: { src: string | null; id: number }) {
  const [failed, setFailed] = useState(false);
  const show = src && !failed;
  return (
    <span className={`playlist-art${show ? '' : ` ${coverPlaceholderClass(id)}`}`} aria-hidden="true">
      {show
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
        <AlbumArt src={album.cover} id={album.id} />
        <h3>{album.title}</h3>
        <p>Album · {album.artist.username}</p>
        <span className="playlist-visibility">{songs(album.song_count)}</span>
      </Link>
    );
  }
  if (entry.kind === 'all-about') {
    const { playlist } = entry;
    return (
      <Link className="playlist-card" to={links.musicianSongs(String(playlist.id))}>
        <PlaylistCover src={playlist.artist.avatar_url} seed={playlist.id} />
        <h3>{allAboutTitle(playlist.artist)}</h3>
        <p>Playlist · by {ALL_ABOUT_CREATOR}</p>
        <span className="playlist-visibility">{songs(playlist.song_count)}</span>
      </Link>
    );
  }
  const { playlist } = entry;
  return (
    <Link className="playlist-card" to={links.playlist(String(playlist.id))}>
      <PlaylistCover src={playlist.cover_url} seed={playlist.id} />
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

export function LibraryGrid({ newPlaylistButton }: { newPlaylistButton: ReactNode }) {
  const [overview, setOverview] = useState<LibraryOverview | null>(null);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreError, setMoreError] = useState('');

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError('');
    setMoreError('');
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
  const moreToShow = overview !== null
    && SECTIONS[filter].some((key) => hasMore(overview, key));

  /** The next page of each type the current filter shows. */
  async function showMore() {
    if (!overview || loadingMore) return;
    const nextPage = (key: SectionKey) =>
      Math.floor(overview[key].results.length / LIBRARY_PAGE_SIZE) + 1;
    const wanted = SECTIONS[filter].filter((key) => hasMore(overview, key));
    setLoadingMore(true);
    setMoreError('');
    try {
      const [own, albums, saved, allAbout] = await Promise.all([
        wanted.includes('playlists') ? playlistApi.list(nextPage('playlists'), LIBRARY_PAGE_SIZE) : null,
        wanted.includes('saved_albums') ? libraryApi.savedAlbums(nextPage('saved_albums')) : null,
        wanted.includes('saved_playlists') ? libraryApi.savedPlaylists(nextPage('saved_playlists')) : null,
        wanted.includes('saved_artist_playlists')
          ? libraryApi.savedArtistPlaylists(nextPage('saved_artist_playlists')) : null,
      ]);
      setOverview((current) => current && {
        ...current,
        playlists: own ? extend(current.playlists, own) : current.playlists,
        saved_albums: albums ? extend(current.saved_albums, albums) : current.saved_albums,
        saved_playlists: saved ? extend(current.saved_playlists, saved) : current.saved_playlists,
        saved_artist_playlists: allAbout
          ? extend(current.saved_artist_playlists, allAbout) : current.saved_artist_playlists,
      });
    } catch (err) {
      setMoreError(playlistErrorMessage(err));
    } finally {
      setLoadingMore(false);
    }
  }

  return (
    <section aria-label="Playlists and albums">
      <div className="playlist-section-heading playlist-library-toolbar">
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
        <div className="playlist-library-actions">
          {newPlaylistButton}
          <button
            className="round-button round-button-tip-end"
            type="button"
            disabled={loading}
            onClick={() => setRevision((value) => value + 1)}
            aria-label="Refresh"
            data-tooltip="Refresh"
          >
            <Icon name="refresh" />
          </button>
        </div>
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
          {moreError && <p className="playlist-library-note" role="alert">{moreError}</p>}
          {moreToShow && (
            <div className="playlist-show-more">
              <button
                type="button"
                className="playlist-button"
                disabled={loadingMore}
                onClick={showMore}
              >
                {loadingMore ? 'Loading...' : 'Show more'}
              </button>
            </div>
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
