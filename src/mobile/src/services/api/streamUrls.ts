/** Time-limited addresses of the audio files. */
import { isServerId, toId } from './adapters';
import { ApiError } from './errors';
import type { HttpClient } from './httpClient';

/** A URL this close to its end is not used any more. */
const EXPIRY_MARGIN_MS = 60_000;
/** The most songs the server takes in one request. */
const BATCH_LIMIT = 50;

export interface StreamUrls {
  get(songId: string, options?: { fresh?: boolean }): Promise<string>;
  /** Whether a known URL can still be used. */
  isFresh(songId: string): boolean;
  /** Gets the URLs of coming songs in one request. Never rejects. */
  prefetch(songIds: string[]): Promise<void>;
}

interface AccessDto {
  stream_url: string;
  expires_at: string;
}

export function createStreamUrls(http: HttpClient, now: () => number = Date.now): StreamUrls {
  const known = new Map<string, { url: string; expiresAt: number }>();

  const keep = (songId: string, dto: AccessDto) => {
    known.set(songId, { url: dto.stream_url, expiresAt: Date.parse(dto.expires_at) });
    return dto.stream_url;
  };

  const isFresh = (songId: string) =>
    (known.get(songId)?.expiresAt ?? 0) - now() > EXPIRY_MARGIN_MS;

  return {
    isFresh,

    async get(songId, options) {
      if (!isServerId(songId)) throw new ApiError(404, 'not_found', 'Song not found.');
      if (!options?.fresh && isFresh(songId)) return known.get(songId)!.url;
      return keep(songId, await http.request<AccessDto>(`catalogue/songs/${songId}/stream/`));
    },

    async prefetch(songIds) {
      const wanted = songIds.filter((id) => isServerId(id) && !isFresh(id)).slice(0, BATCH_LIMIT);
      if (wanted.length === 0) return;
      try {
        const { results } = await http.request<{
          results: (AccessDto & { song: { id: number } })[];
        }>('stream-urls/', { method: 'POST', body: { song_ids: wanted.map(Number) } });
        results.forEach((result) => keep(toId(result.song.id), result));
      } catch {
        // Only a head start; each song is asked for again when it is played.
      }
    },
  };
}
