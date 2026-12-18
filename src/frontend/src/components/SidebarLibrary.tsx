// The signed-in user's library in the sidebar: liked songs and their playlists, a click away.
// It makes no request: the playlists come from the last time My library loaded them.

import { useEffect, useState } from 'react';
import { NavLink } from 'react-router-dom';
import { links, paths } from '../app/paths';
import { useSession } from '../auth/SessionContext';
import {
  loadSidebarPlaylists,
  saveSidebarPlaylists,
  subscribeLibraryPlaylists,
} from '../features/library/sidebarLibrary';
import type { SidebarPlaylist } from '../features/library/sidebarLibrary';
import { gradientFor } from '../features/rooms/gradientCut';
import { Icon } from './Icon';

const SHOWN = 6;

export function SidebarLibrary({ onNavigate }: { onNavigate?: () => void }) {
  const { session } = useSession();
  const userId = session.status === 'authenticated' ? session.userId ?? null : null;
  const [playlists, setPlaylists] = useState<SidebarPlaylist[]>([]);

  useEffect(() => {
    if (!userId) return;
    setPlaylists(loadSidebarPlaylists(userId));
    return subscribeLibraryPlaylists((next) => {
      setPlaylists(next);
      saveSidebarPlaylists(userId, next);
    });
  }, [userId]);

  if (session.status !== 'authenticated') return null;
  const itemClass = ({ isActive }: { isActive: boolean }) =>
    `nav-item nav-library-item${isActive ? ' nav-item-active' : ''}`;
  return (
    <>
      <span className="nav-caption nav-caption-separated">Library</span>
      <div className="nav-group nav-library">
        <NavLink to={paths.likedSongs} end onClick={onNavigate} className={itemClass}>
          <span className="nav-library-art nav-library-liked" aria-hidden="true"><Icon name="bookmark" /></span>
          <span>Liked songs</span>
        </NavLink>
        {playlists.slice(0, SHOWN).map((playlist) => (
          <NavLink key={playlist.id} to={links.playlist(String(playlist.id))} onClick={onNavigate} className={itemClass}>
            <span className={`nav-library-art ${gradientFor(playlist.id)}`} aria-hidden="true">
              {playlist.cover_url
                ? <img src={playlist.cover_url} alt="" loading="lazy" onError={(event) => event.currentTarget.remove()} />
                : <Icon name="music" />}
            </span>
            <span className="nav-library-name">{playlist.name}</span>
          </NavLink>
        ))}
      </div>
    </>
  );
}
