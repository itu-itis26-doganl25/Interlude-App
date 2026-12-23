import { useCallback, useRef, useState } from 'react';
import { CreatePlaylistDialog } from './CreatePlaylistDialog';
import { LibraryGrid } from '../library/LibraryGrid';
import { Icon } from '../../components/Icon';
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
    <section className="playlist-page playlist-library-page">
      <header className="playlist-header">
        <h1>My library</h1>
        <p>Your playlists, the albums you saved and playlists you saved from other people.</p>
      </header>

      {creating && <CreatePlaylistDialog onClose={closeDialog} />}

      <LibraryGrid newPlaylistButton={(
        <button
          ref={openerRef}
          type="button"
          className="round-button round-button-primary round-button-tip-end"
          onClick={() => setCreating(true)}
          aria-label="New playlist"
          data-tooltip="New playlist"
        >
          <Icon name="plus" />
        </button>
      )} />
    </section>
  );
}
