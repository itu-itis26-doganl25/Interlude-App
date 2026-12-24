import { useState } from 'react';
import { Icon, type IconName } from '../../components/Icon';
import { useRoomSongDetails } from './useRoomSongDetails';
import type { RoomSong } from './api';
import './roomSongArtwork.css';
import { coverPlaceholderClass } from './gradientCut';

export function RoomSongArtwork({
  song,
  fallback = 'music',
}: {
  song: RoomSong | null;
  fallback?: IconName;
}) {
  const songId = song?.id;
  const src = useRoomSongDetails(songId)?.cover ?? null;
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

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
