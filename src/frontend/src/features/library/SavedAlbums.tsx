// Albums the user saved, shown on "My library" (between their playlists and saved playlists).
import { useEffect, useState } from 'react';
import type { Page } from '../catalogue/api';
import { AlbumCard } from '../catalogue/shared';
import '../catalogue/catalogue.css';
import '../playlists/playlists.css';
import { libraryApi } from './api';
import type { SavedAlbum } from './api';
import { SaveButton } from './SaveButton';

export function SavedAlbums() {
  const [data, setData] = useState<Page<SavedAlbum> | null>(null);
  const [page, setPage] = useState(1);
  const [revision, setRevision] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(false);

    libraryApi.savedAlbums(page)
      .then((result) => {
        if (active) setData(result);
      })
      .catch(() => {
        if (active) setError(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [page, revision]);

  return (
    <section aria-labelledby="saved-albums-heading">
      <div className="playlist-section-heading">
        <h2 id="saved-albums-heading">Saved albums</h2>
      </div>

      {loading ? (
        <p role="status">Loading saved albums...</p>
      ) : error ? (
        <div className="playlist-panel" role="alert">
          <p>We couldn't load your saved albums.</p>
          <button className="playlist-button" onClick={() => setRevision((value) => value + 1)}>
            Try again
          </button>
        </div>
      ) : data?.results.length ? (
        <>
          <div className="cat-album-grid">
            {data.results.map((album) => <AlbumCard key={album.id} album={album} />)}
          </div>

          {(data.previous || data.next) && (
            <div className="playlist-pagination">
              <button
                className="playlist-button"
                disabled={!data.previous}
                onClick={() => setPage((value) => value - 1)}
              >
                Previous
              </button>
              <span>Page {page}</span>
              <button
                className="playlist-button"
                disabled={!data.next}
                onClick={() => setPage((value) => value + 1)}
              >
                Next
              </button>
            </div>
          )}
        </>
      ) : (
        <div className="playlist-panel">
          <h3>No saved albums yet</h3>
          <p>Open an album and choose “Save to my library” to keep it here.</p>
        </div>
      )}
    </section>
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
      className="player-control-button"
    />
  );
}
