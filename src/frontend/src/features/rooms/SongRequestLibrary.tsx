// Owner: B (Lara Doğan). Request songs from the user's library (WBS-9.7).

import { useEffect, useState } from 'react';
import { libraryApi } from '../library/api';
import { playlistApi } from '../playlists/api';
import type { Playlist } from '../playlists/api';
import { catalogueApi } from '../catalogue/api';
import type { SavedAlbum } from '../library/api';
import type { RoomSong } from './api';

type Source = 'liked' | 'own' | 'saved' | 'albums';
type Selection = { kind: 'playlist' | 'album'; id: number; name: string };
type Result =
  | { status: 'loading' }
  | { status: 'error' }
  | { status: 'songs'; songs: RoomSong[]; previous: boolean; next: boolean }
  | { status: 'playlists'; playlists: Playlist[]; previous: boolean; next: boolean }
  | { status: 'albums'; albums: SavedAlbum[]; previous: boolean; next: boolean };

const sources: { id: Source; label: string }[] = [
  { id: 'liked', label: 'Liked songs' },
  { id: 'own', label: 'My playlists' },
  { id: 'saved', label: 'Saved playlists' },
  { id: 'albums', label: 'Saved albums' },
];

export function SongRequestLibrary({
  disabled,
  onRequest,
  addsToQueue = false,
}: {
  disabled: boolean;
  onRequest: (song: RoomSong) => void;
  /** The host adds songs to the queue instead of requesting them. */
  addsToQueue?: boolean;
}) {
  const [source, setSource] = useState<Source>('liked');
  const [page, setPage] = useState(1);
  const [selected, setSelected] = useState<Selection | null>(null);
  const [result, setResult] = useState<Result>({ status: 'loading' });
  const [retry, setRetry] = useState(0);
  const selectedId = selected?.id;
  const selectedKind = selected?.kind;

  useEffect(() => {
    let active = true;

    async function load() {
      try {
        let value: Result;
        if (selectedId !== undefined && selectedKind === 'album') {
          const detail = await catalogueApi.album(selectedId);
          value = {
            status: 'songs',
            songs: detail.songs
              .filter((song) => song.is_published)
              .map((song) => ({ id: song.id, title: song.title })),
            previous: false,
            next: false,
          };
        } else if (selectedId !== undefined) {
          const detail = await playlistApi.detail(selectedId);
          value = {
            status: 'songs',
            songs: [...detail.items]
              .sort((a, b) => a.position - b.position)
              .flatMap((item) =>
                item.is_playable && item.song
                  ? [{ id: item.song.id, title: item.song.title }]
                  : [],
              ),
            previous: false,
            next: false,
          };
        } else if (source === 'liked') {
          const data = await libraryApi.likedSongs(page);
          value = {
            status: 'songs',
            songs: data.results
              .filter((song) => song.is_published)
              .map((song) => ({ id: song.id, title: song.title })),
            previous: Boolean(data.previous),
            next: Boolean(data.next),
          };
        } else if (source === 'albums') {
          const data = await libraryApi.savedAlbums(page);
          value = {
            status: 'albums',
            albums: data.results,
            previous: Boolean(data.previous),
            next: Boolean(data.next),
          };
        } else {
          const data = source === 'own'
            ? await playlistApi.list(page)
            : await libraryApi.savedPlaylists(page);
          value = {
            status: 'playlists',
            playlists: data.results,
            previous: Boolean(data.previous),
            next: Boolean(data.next),
          };
        }

        if (active) setResult(value);
      } catch {
        if (active) setResult({ status: 'error' });
      }
    }

    void load();
    return () => { active = false; };
  }, [source, page, selectedId, selectedKind, retry]);

  function chooseSource(next: Source) {
    if (source === next && !selected && page === 1) return;
    setResult({ status: 'loading' });
    setSource(next);
    setSelected(null);
    setPage(1);
  }

  function changePage(next: number) {
    setResult({ status: 'loading' });
    setPage(next);
  }

  return (
    <div className="song-request-library">
      <div className="song-library-tabs" aria-label="Library sources">
        {sources.map((item) => (
          <button
            key={item.id}
            type="button"
            aria-pressed={source === item.id}
            onClick={() => chooseSource(item.id)}
          >
            {item.label}
          </button>
        ))}
      </div>

      {selected && (
        <div className="song-library-heading">
          <button
            type="button"
            className="playlist-button"
            onClick={() => {
              setResult({ status: 'loading' });
              setSelected(null);
            }}
          >
            Back
          </button>
          <strong>{selected.name}</strong>
        </div>
      )}

      {result.status === 'loading' && <p role="status">Loading library...</p>}
      {result.status === 'error' && (
        <div>
          <p role="alert">Unable to load your library.</p>
          <button
            type="button"
            className="playlist-button"
            onClick={() => {
              setResult({ status: 'loading' });
              setRetry((current) => current + 1);
            }}
          >
            Retry
          </button>
        </div>
      )}

      {result.status === 'songs' && (
        result.songs.length === 0 ? <p>No playable songs here.</p> : (
          <ul className="room-participants song-picker-results">
            {result.songs.map((song) => (
              <li key={song.id}>
                <span className="song-name" title={song.title}>{song.title}</span>
                <button
                  type="button"
                  className="playlist-button"
                  disabled={disabled}
                  aria-label={addsToQueue ? `Add ${song.title} to queue` : `Request ${song.title}`}
                  onClick={() => onRequest(song)}
                >
                  {addsToQueue ? 'Add' : 'Request'}
                </button>
              </li>
            ))}
          </ul>
        )
      )}

      {result.status === 'playlists' && (
        result.playlists.length === 0 ? <p>No playlists here.</p> : (
          <ul className="room-participants song-picker-results">
            {result.playlists.map((playlist) => (
              <li key={playlist.id}>
                <div className="song-request-info">
                  <strong>{playlist.name}</strong>
                  <p>{playlist.item_count} songs</p>
                </div>
                <button
                  type="button"
                  className="playlist-button"
                  aria-label={`Open ${playlist.name}`}
                  onClick={() => {
                    setResult({ status: 'loading' });
                    setSelected({ kind: 'playlist', id: playlist.id, name: playlist.name });
                  }}
                >
                  Open
                </button>
              </li>
            ))}
          </ul>
        )
      )}

      {result.status === 'albums' && (
        result.albums.length === 0 ? <p>No saved albums here.</p> : (
          <ul className="room-participants song-picker-results">
            {result.albums.map((album) => (
              <li key={album.id}>
                <div className="song-request-info">
                  <strong>{album.title}</strong>
                  <p>{album.song_count} songs</p>
                </div>
                <button
                  type="button"
                  className="playlist-button"
                  aria-label={`Open ${album.title}`}
                  onClick={() => {
                    setResult({ status: 'loading' });
                    setSelected({ kind: 'album', id: album.id, name: album.title });
                  }}
                >
                  Open
                </button>
              </li>
            ))}
          </ul>
        )
      )}

      {(result.status === 'songs' || result.status === 'playlists' || result.status === 'albums')
        && !selected && (result.previous || result.next) && (
          <div className="song-library-pagination">
            <button
              type="button"
              className="playlist-button"
              disabled={!result.previous}
              onClick={() => changePage(page - 1)}
            >
              Previous
            </button>
            <span>Page {page}</span>
            <button
              type="button"
              className="playlist-button"
              disabled={!result.next}
              onClick={() => changePage(page + 1)}
            >
              Next
            </button>
          </div>
        )}
    </div>
  );
}
