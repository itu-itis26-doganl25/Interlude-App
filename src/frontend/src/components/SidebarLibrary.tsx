// The signed-in user's library in the sidebar, like Spotify: liked songs, their playlists,
// and the albums and playlists they saved, newest first. It loads the library itself and
// reloads when the library changes (libraryEvents) or My library is opened.

import { useEffect, useState } from 'react';
import { Link, NavLink, useLocation } from 'react-router-dom';
import { links, paths } from '../app/paths';
import { useSession } from '../auth/SessionContext';
import { libraryApi } from '../features/library/api';
import type { LibraryOverview } from '../features/library/api';
import { onLibraryChanged } from '../features/library/libraryEvents';
import { ALL_ABOUT_CREATOR, allAboutTitle } from '../features/profiles/allAbout';
import { coverPlaceholderClass } from '../features/rooms/gradientCut';
import { Icon } from './Icon';

/** How many items the sidebar lists before "Show all". */
const SHOWN = 12;

interface Item {
  key: string;
  to: string;
  name: string;
  meta: string;
  cover: string | null;
  seed: number;
  icon: 'music' | 'disc';
  /** For sorting saved items with the user's own playlists: newest first. */
  at: string;
}

/** Only a real overview is used: anything else (an error page, an older server) is ignored. */
function isOverview(value: unknown): value is LibraryOverview {
  const v = value as Partial<LibraryOverview> | null;
  return Boolean(
    v && Array.isArray(v.playlists?.results) && Array.isArray(v.saved_albums?.results)
      && Array.isArray(v.saved_playlists?.results)
      && Array.isArray(v.saved_artist_playlists?.results) && typeof v.liked_songs?.count === 'number',
  );
}

function itemsOf(overview: LibraryOverview, username?: string): Item[] {
  const items: Item[] = [
    ...overview.playlists.results.map((playlist) => ({
      key: `own-${playlist.id}`, to: links.playlist(String(playlist.id)), name: playlist.name,
      meta: `Playlist · ${username ?? playlist.owner.username}`, cover: playlist.cover_url,
      seed: playlist.id, icon: 'music' as const, at: playlist.updated_at,
    })),
    ...overview.saved_albums.results.map((album) => ({
      key: `album-${album.id}`, to: links.album(String(album.id)), name: album.title,
      meta: `Album · ${album.artist.username}`, cover: album.cover,
      seed: album.id, icon: 'disc' as const, at: album.saved_at,
    })),
    ...overview.saved_playlists.results.map((playlist) => ({
      key: `saved-${playlist.id}`, to: links.playlist(String(playlist.id)), name: playlist.name,
      meta: `Playlist · ${playlist.owner.username}`, cover: playlist.cover_url,
      seed: playlist.id, icon: 'music' as const, at: playlist.saved_at,
    })),
    ...overview.saved_artist_playlists.results.map((playlist) => ({
      key: `all-about-${playlist.id}`, to: links.musicianSongs(String(playlist.id)),
      name: allAboutTitle(playlist.artist), meta: `Playlist · ${ALL_ABOUT_CREATOR}`,
      cover: playlist.artist.avatar_url, seed: playlist.id, icon: 'music' as const,
      at: playlist.saved_at,
    })),
  ];
  return items.sort((a, b) => b.at.localeCompare(a.at));
}

function Art({ item }: { item: Item }) {
  const [failed, setFailed] = useState(false);
  const show = item.cover && !failed;
  return (
    <span className={`nav-library-art${show ? '' : ` ${coverPlaceholderClass(item.seed)}`}`} aria-hidden="true">
      {show ? <img src={item.cover ?? ''} alt="" loading="lazy" onError={() => setFailed(true)} /> : <Icon name={item.icon} />}
    </span>
  );
}

export function SidebarLibrary({ onNavigate }: { onNavigate?: () => void }) {
  const { session } = useSession();
  const signedIn = session.status === 'authenticated';
  const username = signedIn ? session.username : undefined;
  const { pathname } = useLocation();
  const onLibraryPage = pathname === paths.playlists;
  const [overview, setOverview] = useState<LibraryOverview | null>(null);
  const [revision, setRevision] = useState(0);

  useEffect(() => onLibraryChanged(() => setRevision((value) => value + 1)), []);

  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    libraryApi.overview(SHOWN)
      .then((result) => { if (active && isOverview(result)) setOverview(result); })
      .catch(() => { /* the sidebar just keeps what it had */ });
    return () => { active = false; };
    // Opening My library refreshes the list too, in case it changed in another tab.
  }, [signedIn, revision, onLibraryPage]);

  if (!signedIn) return null;
  const items = overview ? itemsOf(overview, username) : [];
  const total = overview
    ? overview.playlists.count + overview.saved_albums.count
      + overview.saved_playlists.count + overview.saved_artist_playlists.count
    : 0;
  const itemClass = ({ isActive }: { isActive: boolean }) =>
    `nav-item nav-library-item${isActive ? ' nav-item-active' : ''}`;

  return (
    <section className="nav-library" aria-label="Your library">
      <div className="nav-library-head">
        <span className="nav-caption nav-caption-separated">LIBRARY</span>
        <Link className="nav-library-all" to={paths.playlists} onClick={onNavigate}>Show all</Link>
      </div>
      <div className="nav-group">
        <NavLink to={paths.likedSongs} end onClick={onNavigate} className={itemClass}>
          <span className="nav-library-art nav-library-liked" aria-hidden="true"><Icon name="bookmark" /></span>
          <span className="nav-library-text">
            <span className="nav-library-name">Liked songs</span>
            <span className="nav-library-meta">
              Playlist{overview ? ` · ${overview.liked_songs.count} ${overview.liked_songs.count === 1 ? 'song' : 'songs'}` : ''}
            </span>
          </span>
        </NavLink>
        {items.slice(0, SHOWN).map((item) => (
          <NavLink key={item.key} to={item.to} end onClick={onNavigate} className={itemClass}>
            <Art item={item} />
            <span className="nav-library-text">
              <span className="nav-library-name">{item.name}</span>
              <span className="nav-library-meta">{item.meta}</span>
            </span>
          </NavLink>
        ))}
        {overview && total === 0 && (
          <p className="nav-library-empty">Make a playlist or save an album to see it here.</p>
        )}
      </div>
    </section>
  );
}
