/** Songs to play after the current one. */
import type { RecommendationService } from '../recommendationService';
import { isServerId } from './adapters';
import type { ArtistNames } from './artistNames';
import { toSong, type SongDto } from './catalogAdapters';
import type { HttpClient } from './httpClient';

/** The most the server returns, and the most ids it takes to leave out. */
const MAX_LIMIT = 10;
const MAX_EXCLUDED = 100;

export function createApiRecommendationService(
  http: HttpClient,
  artistNames: ArtistNames,
): RecommendationService {
  return {
    async getUpNext({ seedSongId, excludeSongIds, limit }) {
      if (!isServerId(seedSongId)) return [];
      const exclude = excludeSongIds.filter(isServerId).slice(-MAX_EXCLUDED).join(',');
      const songs = await http.request<SongDto[]>('analytics/up-next/', {
        query: {
          seed: Number(seedSongId),
          exclude: exclude || undefined,
          limit: Math.min(limit, MAX_LIMIT),
        },
      });
      const names = await artistNames.resolve(songs.map((song) => song.artist));
      return songs.map((song) => toSong(song, names));
    },
  };
}
