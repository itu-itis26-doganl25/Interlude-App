import { useCallback, useRef, useState } from 'react';
import { CreatePlaylistDialog } from './CreatePlaylistDialog';
import { LibraryGrid } from '../library/LibraryGrid';
import './playlists.css';

/** "My library": your playlists first, then the albums and playlists you saved. */
export function PlaylistListPage() {
  const [creating, setCreating] = useState(false);
  const openerRef = useRef<HTMLButtonElement>(null);

  const closeDialog = useCallback(() => {
    setCreating(false);
    openerRef.current?.focus(); // back to "New playlist"
  }, []);

  return (
    <section className="playlist-page">
      <header className="playlist-header playlist-header-row">
        <div className="playlist-header">
          <span className="playlist-eyebrow">YOUR LIBRARY</span>
          <h1>My library</h1>
          <p>Your playlists, the albums you saved and playlists you saved from other people.</p>
        </div>
        <button
          ref={openerRef}
          type="button"
          className="playlist-button playlist-button-primary playlist-new-button"
          onClick={() => setCreating(true)}
        >
          <span aria-hidden="true">+</span> New playlist
        </button>
      </header>

      {creating && <CreatePlaylistDialog onClose={closeDialog} />}

      <LibraryGrid />
    </section>
  );
}
