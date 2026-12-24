// Owner: B (Lara Doğan). Song Requests UI (WBS-9.7).

import { catalogueApi } from '../catalogue/api';
import type { RoomSong } from './api';

export async function searchRequestSongs(
  query: string,
): Promise<RoomSong[]> {
  const search = query.trim();

  if (!search) return [];

  const response = await catalogueApi.songs({
    search,
    page: 1,
    pageSize: 20,
    ordering: 'title',
  });

  return response.results
    .filter((song) => song.is_published)
    .map((song) => ({
      id: song.id,
      title: song.title,
    }));
}
