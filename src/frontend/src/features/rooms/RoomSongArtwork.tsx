import { useEffect, useState } from 'react';
import { Icon, type IconName } from '../../components/Icon';
import { catalogueApi } from '../catalogue/api';
import type { RoomSong } from './api';
import './roomSongArtwork.css';
import { coverPlaceholderClass } from './gradientCut';

// Share concurrent lookups between the room panel and player bar.
const pendingArtwork = new Map<number, Promise<string | null>>();

function loadArtwork(songId: number): Promise<string | null> {
  const pending = pendingArtwork.get(songId);
  if (pending) return pending;

  const request = Promise.resolve()
    .then(() => catalogueApi.song(songId))
    .then(async (song) => {
      if (song.cover) return song.cover;
      if (song.album !== null) {
        const album = await catalogueApi.album(song.album);
        return album.cover;
      }
      return null;
    })
    .catch(() => null);

  pendingArtwork.set(songId, request);
  void request.then(() => pendingArtwork.delete(songId));
  return request;
}

export function RoomSongArtwork({
  song,
  fallback = 'music',
}: {
  song: RoomSong | null;
  fallback?: IconName;
}) {
  const songId = song?.id;
  const [artwork, setArtwork] = useState<{
    songId: number;
    src: string | null;
  } | null>(null);
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  useEffect(() => {
    if (songId === undefined) return;

    let active = true;

    void loadArtwork(songId).then((src) => {
      if (active) setArtwork({ songId, src });
    });

    return () => { active = false; };
  }, [songId]);

  const src =
    artwork && artwork.songId === songId ? artwork.src : null;

  return src && src !== failedSrc ? (
    <img
      className="room-song-artwork"
      src={src}
      alt=""
      onError={() => setFailedSrc(src)}
    />
  ) : (
    <span className={`room-song-artwork-empty ${coverPlaceholderClass(songId)}`}><Icon name={fallback} /></span>
  );
}
