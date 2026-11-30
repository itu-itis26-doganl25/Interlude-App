import { useCallback, useEffect, useState } from 'react';
import { musicService, type AlbumDetail } from '@/services';

export function useAlbum(albumId: string) {
  const [detail, setDetail] = useState<AlbumDetail | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    musicService.getAlbum(albumId).then(
      (loaded) => active && setDetail(loaded),
      () => active && setError('Could not load this album.'),
    );
    return () => {
      active = false;
    };
  }, [albumId, attempt]);

  const retry = useCallback(() => {
    setError(null);
    setAttempt((value) => value + 1);
  }, []);

  return { detail, error, retry };
}
