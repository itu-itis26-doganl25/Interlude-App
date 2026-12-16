/** Likes, saved albums, followed artists and playlists. */
import type { Playlist } from '@/types/models';
import type { LibraryService } from '../libraryService';
import { isServerId, toId } from './adapters';
import type { ArtistNames } from './artistNames';
import {
  toAlbum,
  toArtist,
  toSong,
  type AlbumDto,
  type ArtistDto,
  type Names,
  type PersonRef,
  type SongDto,
} from './catalogAdapters';
import { ApiError } from './errors';
import type { HttpClient } from './httpClient';
import { mapLimit, REQUEST_LIMIT } from './mapLimit';

/** The most the overview returns per section, and the most a list page holds. */
const OVERVIEW_LIMIT = 50;
const PAGE_SIZE = 100;

interface PlaylistDto {
  id: number;
  name: string;
  owner: PersonRef;
  cover_url: string | null;
  item_count: number;
  created_at: string;
}

interface ItemDto {
  id: number;
  /** null when the song may no longer be played. */
  song: { id: number } | null;
}

type PlaylistDetailDto = PlaylistDto & { items: ItemDto[] };

interface Section<T> {
  count: number;
  results: T[];
}

export function createApiLibraryService(
  http: HttpClient,
  artistNames: ArtistNames,
): LibraryService {
  /** Removing a song needs the ids of its playlist items: playlist → song → items. */
  const itemsOf = new Map<string, Map<string, number[]>>();

  const rememberItems = (playlistId: string, items: ItemDto[]) => {
    const songs = new Map<string, number[]>();
    for (const item of items) {
      if (!item.song) continue;
      const songId = toId(item.song.id);
      songs.set(songId, [...(songs.get(songId) ?? []), item.id]);
    }
    itemsOf.set(playlistId, songs);
    return songs;
  };

  /** The whole list of a section the overview may have cut short. */
  const complete = async <T>(section: Section<T>, path: string): Promise<T[]> => {
    if (section.count <= section.results.length) return section.results;
    const all: T[] = [];
    for (let page = 1; ; page++) {
      const body = await http.request<{ next: string | null; results: T[] }>(path, {
        query: { page, page_size: PAGE_SIZE },
      });
      all.push(...body.results);
      if (!body.next) return all;
    }
  };

  const toPlaylist = (dto: PlaylistDto, names: Names, songIds: string[]): Playlist => ({
    id: toId(dto.id),
    name: dto.name,
    ownerId: toId(dto.owner.id),
    ownerName: names.get(dto.owner.id) ?? dto.owner.username,
    coverUrl: dto.cover_url,
    songIds,
    songCount: dto.item_count,
    createdAt: dto.created_at,
  });

  const getDetail = async (playlistId: string) => {
    const dto = await http.request<PlaylistDetailDto>(`playlists/${playlistId}/`);
    // A song added twice on the web is shown once; removing it removes both.
    return { dto, songIds: [...rememberItems(playlistId, dto.items).keys()] };
  };

  const toggle = async (path: string, on: boolean) => {
    await http.request(path, { method: on ? 'POST' : 'DELETE' });
  };

  return {
    async getLibrary() {
      const overview = await http.request<{
        liked_songs: Section<SongDto>;
        saved_albums: Section<AlbumDto>;
        followed_artists: Section<ArtistDto>;
        playlists: Section<PlaylistDto>;
        saved_playlists: Section<PlaylistDto>;
      }>('library/', { query: { limit: OVERVIEW_LIMIT } });

      const [songs, albums, own, saved] = await Promise.all([
        complete(overview.liked_songs, 'library/songs/'),
        complete(overview.saved_albums, 'library/albums/'),
        complete(overview.playlists, 'playlists/'),
        complete(overview.saved_playlists, 'library/playlists/'),
      ]);
      const [names, details] = await Promise.all([
        artistNames.resolve([
          ...songs.map((song) => song.artist),
          ...albums.map((album) => album.artist),
          ...saved.map((playlist) => playlist.owner),
        ]),
        mapLimit(own, REQUEST_LIMIT, (playlist) => getDetail(toId(playlist.id))),
      ]);

      return {
        likedSongs: songs.map((song) => toSong(song, names)),
        savedAlbums: albums.map((album) => toAlbum(album, names)),
        // The first page only; more followed artists than that are not listed.
        followedArtists: overview.followed_artists.results.map(toArtist),
        playlists: own.map((playlist, i) => toPlaylist(playlist, names, details[i].songIds)),
        savedPlaylists: saved.map((playlist) => toPlaylist(playlist, names, [])),
      };
    },

    setLiked: (songId, liked) => toggle(`catalogue/songs/${songId}/like/`, liked),
    setAlbumSaved: (albumId, saved) => toggle(`library/albums/${albumId}/`, saved),
    setPlaylistSaved: (playlistId, saved) => toggle(`library/playlists/${playlistId}/`, saved),

    async getPlaylist(playlistId) {
      if (!isServerId(playlistId)) throw new ApiError(404, 'not_found', 'Playlist not found.');
      const { dto, songIds } = await getDetail(playlistId);
      const names = await artistNames.resolve([dto.owner]);
      // The detail counts every item; the screen shows what can be played.
      return { ...toPlaylist(dto, names, songIds), songCount: songIds.length };
    },

    async createPlaylist(name) {
      const dto = await http.request<PlaylistDto>('playlists/', {
        method: 'POST',
        body: { name },
      });
      itemsOf.set(toId(dto.id), new Map());
      return toPlaylist(dto, new Map(), []);
    },

    async addSongToPlaylist(playlistId, songId) {
      const item = await http.request<{ id: number }>(`playlists/${playlistId}/items/`, {
        method: 'POST',
        body: { song: Number(songId) },
      });
      itemsOf.get(playlistId)?.set(songId, [item.id]);
    },

    async removeSongFromPlaylist(playlistId, songId) {
      let ids = itemsOf.get(playlistId)?.get(songId);
      if (!ids) {
        await getDetail(playlistId);
        ids = itemsOf.get(playlistId)?.get(songId) ?? [];
      }
      for (const id of ids) {
        await http.request(`playlists/${playlistId}/items/${id}/`, { method: 'DELETE' });
      }
      itemsOf.get(playlistId)?.delete(songId);
    },
  };
}
