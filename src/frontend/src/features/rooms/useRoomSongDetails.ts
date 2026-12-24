import { useEffect, useState } from 'react';
import { catalogueApi } from '../catalogue/api';

interface RoomSongDetails {
  artist: string;
  album: string | null;
  cover: string | null;
}

// The room panel, global player and system media session share concurrent lookups.
const pending = new Map<number, Promise<RoomSongDetails | null>>();

function loadDetails(songId: number): Promise<RoomSongDetails | null> {
  const existing = pending.get(songId);
  if (existing) return existing;

  const request = Promise.resolve()
    .then(() => catalogueApi.song(songId))
    .then(async (song) => {
      let cover = song.cover;
      if (!cover && song.album !== null) {
        cover = await catalogueApi.album(song.album)
          .then((album) => album.cover)
          .catch(() => null);
      }
      return { artist: song.artist?.username ?? '', album: song.album_title ?? null, cover };
    })
    .catch(() => null);

  pending.set(songId, request);
  void request.then(() => pending.delete(songId));
  return request;
}

export function useRoomSongDetails(songId: number | undefined) {
  const [details, setDetails] = useState<{ songId: number; value: RoomSongDetails | null } | null>(null);

  useEffect(() => {
    if (songId === undefined) return;
    let active = true;
    void loadDetails(songId).then((value) => {
      if (active) setDetails({ songId, value });
    });
    return () => { active = false; };
  }, [songId]);

  return details?.songId === songId ? details?.value ?? null : null;
}
