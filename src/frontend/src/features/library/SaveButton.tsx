// "Save to my library" toggle for an album or someone else's playlist.
import { useEffect, useState } from 'react';
import { Icon } from '../../components/Icon';
import { libraryApi } from './api';
import type { SaveState, SaveStatus } from './api';

/**
 * The server decides whether the item may be saved (`can_save`: never your own
 * playlist, never a hidden item), so the button stays hidden until it answers,
 * and for good when the answer is no or the check fails (e.g. logged out).
 */
export function SaveButton({ itemKey, load, save, unsave, className, iconOnly = false }: {
  /** Changes when the item changes, to load its state again. */
  itemKey: string;
  load: () => Promise<SaveState>;
  save: () => Promise<SaveStatus>;
  unsave: () => Promise<SaveStatus>;
  className: string;
  /** A bookmark icon with a hover explanation instead of the text. */
  iconOnly?: boolean;
}) {
  const [saved, setSaved] = useState<boolean | null>(null);
  const [canSave, setCanSave] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    load()
      .then((result) => {
        if (!active) return;
        setCanSave(result.can_save);
        setSaved(result.saved);
      })
      .catch(() => {
        if (active) setCanSave(false);
      });
    return () => {
      active = false;
    };
    // `load` is a new function each render; the item key says when to reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [itemKey]);

  if (!canSave || saved === null) return null;

  async function toggle() {
    if (busy) return;
    setBusy(true);
    setError('');
    try {
      const result = saved ? await unsave() : await save();
      setSaved(result.saved);
    } catch {
      setError('Could not update your library. Please try again.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <button
        type="button"
        className={className}
        aria-pressed={saved}
        disabled={busy}
        onClick={toggle}
        aria-label={iconOnly ? (saved ? 'Saved to my library' : 'Save to my library') : undefined}
        data-tooltip={iconOnly
          ? (saved ? 'Saved' : 'Save')
          : undefined}
      >
        {iconOnly
          ? <Icon name="bookmark" className={saved ? 'icon-filled' : undefined} />
          : saved ? 'Saved to my library' : 'Save to my library'}
      </button>
      {error && <p role="alert">{error}</p>}
    </>
  );
}

/** Save / unsave button for someone else's playlist (its detail page). */
export function SavePlaylistButton({ playlistId }: { playlistId: number }) {
  return (
    <SaveButton
      itemKey={`playlist-${playlistId}`}
      load={() => libraryApi.playlistSaved(playlistId)}
      save={() => libraryApi.savePlaylist(playlistId)}
      unsave={() => libraryApi.unsavePlaylist(playlistId)}
      className="round-button"
      iconOnly
    />
  );
}

/** Save / unsave button on an album page. */
export function SaveAlbumButton({ albumId }: { albumId: number }) {
  return (
    <SaveButton
      itemKey={`album-${albumId}`}
      load={() => libraryApi.albumSaved(albumId)}
      save={() => libraryApi.saveAlbum(albumId)}
      unsave={() => libraryApi.unsaveAlbum(albumId)}
      className="round-button"
      iconOnly
    />
  );
}

/** Save / unsave button for an artist's automatic "All about" playlist. */
export function SaveArtistPlaylistButton({ artistId }: { artistId: number }) {
  return (
    <SaveButton
      itemKey={`artist-playlist-${artistId}`}
      load={() => libraryApi.artistPlaylistSaved(artistId)}
      save={() => libraryApi.saveArtistPlaylist(artistId)}
      unsave={() => libraryApi.unsaveArtistPlaylist(artistId)}
      className="round-button"
      iconOnly
    />
  );
}
