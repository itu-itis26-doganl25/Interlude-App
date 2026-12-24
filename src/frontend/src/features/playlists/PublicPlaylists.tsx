// Playlists a user shows on their profile: one row of them, and the rest in a pop-up.
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { createPortal } from 'react-dom';
import { Link } from 'react-router-dom';
import { links } from '../../app/paths';
import { allPages, MAX_PAGE_SIZE } from '../../lib/api/allPages';
import { playlistApi, playlistErrorMessage } from './api';
import type { Playlist, PlaylistPage } from './api';
import { DialogShell, PlaylistCover } from './PlaylistDialogs';
import './playlists.css';

/** Until the grid is measured (and where it can't be). */
const DEFAULT_COLUMNS = 5;

interface PublicPlaylistsProps {
  userId: number;
  /** On your own profile an empty list says so; on others the section is left out. */
  isMe?: boolean;
}

export function PublicPlaylists({ userId, isMe = false }: PublicPlaylistsProps) {
  return <PublicPlaylistList key={userId} userId={userId} isMe={isMe} />;
}

function PublicPlaylistList({ userId, isMe }: Required<PublicPlaylistsProps>) {
  const [data, setData] = useState<PlaylistPage | null>(null);
  const [revision, setRevision] = useState(0);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const gridRef = useRef<HTMLDivElement>(null);
  const columns = useGridColumns(gridRef, data !== null);

  useEffect(() => {
    let active = true;

    setError('');
    setData(null);

    playlistApi.forUser(userId)
      .then((result) => {
        if (active) setData(result);
      })
      .catch((err: unknown) => {
        if (active) setError(playlistErrorMessage(err));
      });

    return () => {
      active = false;
    };
  }, [userId, revision]);

  // Someone else's profile: nothing until there is something to show.
  if (!isMe && !error && !data?.results.length) return null;

  return (
    <section className="profile-section" aria-label="Public playlists">
      <div className="playlist-page">
        <div className="profile-section-head">
          <h2>Public playlists</h2>
          {data && data.count > columns && (
            <button type="button" className="profile-more" aria-haspopup="dialog"
              aria-label="More public playlists" onClick={() => setOpen(true)}>More</button>
          )}
        </div>

        {error ? (
          <div role="alert">
            <p>{error}</p>
            <button
              className="playlist-button"
              onClick={() => setRevision((value) => value + 1)}
            >
              Try again
            </button>
          </div>
        ) : !data ? (
          <p role="status">Loading public playlists...</p>
        ) : data.results.length ? (
          <div className="playlist-grid" ref={gridRef}>
            {data.results.slice(0, columns).map((playlist) => (
              <PlaylistCard key={playlist.id} playlist={playlist} />
            ))}
          </div>
        ) : (
          <p>No public playlists yet.</p>
        )}
      </div>

      {open && createPortal(
        <DialogShell title="Public playlists" titleId="public-playlists-title" onClose={close} wide>
          <AllPublicPlaylists userId={userId} />
        </DialogShell>,
        document.body,
      )}
    </section>
  );
}

function PlaylistCard({ playlist }: { playlist: Playlist }) {
  return (
    <Link className="playlist-card" to={links.playlist(String(playlist.id))}>
      <PlaylistCover src={playlist.cover_url} seed={playlist.id} />
      <h3>{playlist.name}</h3>
      <p>
        {playlist.item_count}
        {playlist.item_count === 1 ? ' song' : ' songs'}
      </p>
    </Link>
  );
}

function AllPublicPlaylists({ userId }: { userId: number }) {
  const [playlists, setPlaylists] = useState<Playlist[] | null>(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    allPages((page) => playlistApi.forUser(userId, page, MAX_PAGE_SIZE))
      .then((all) => {
        if (active) setPlaylists(all);
      })
      .catch((err: unknown) => {
        if (active) setError(playlistErrorMessage(err));
      });
    return () => {
      active = false;
    };
  }, [userId]);

  if (error) return <p role="alert">{error}</p>;
  if (!playlists) return <p role="status">Loading public playlists...</p>;
  return (
    <div className="playlist-grid playlist-dialog-grid">
      {playlists.map((playlist) => <PlaylistCard key={playlist.id} playlist={playlist} />)}
    </div>
  );
}

/** How many columns the grid has right now, so the list can stop after one row. */
function useGridColumns(ref: RefObject<HTMLDivElement | null>, ready: boolean): number {
  const [columns, setColumns] = useState(DEFAULT_COLUMNS);

  useLayoutEffect(() => {
    const grid = ref.current;
    if (!ready || !grid) return;

    function measure() {
      // The computed value lists every column's width: "188px 188px 188px".
      const widths = getComputedStyle(grid!).gridTemplateColumns.match(/[\d.]+px/g);
      if (widths) setColumns(widths.length);
    }

    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(grid);
    return () => observer.disconnect();
  }, [ref, ready]);

  return columns;
}
