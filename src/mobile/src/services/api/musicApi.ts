import type { MusicService } from '../musicService';
import type { ArtistNames } from './artistNames';
import {
  toAlbum,
  toArtist,
  toRoom,
  toSong,
  type AlbumDto,
  type ArtistDto,
  type RoomDto,
  type SongDto,
} from './catalogAdapters';
import { ApiError } from './errors';
import type { HttpClient } from './httpClient';
import { mapLimit, REQUEST_LIMIT } from './mapLimit';

/** The most the server returns per section, and the longest query it accepts. */
const SEARCH_LIMIT = 20;
const MAX_QUERY = 100;

/** Server ids are numbers; anything else cannot exist. */
const isServerId = (id: string) => /^\d+$/.test(id);

export function createApiMusicService(http: HttpClient, artistNames: ArtistNames): MusicService {
  return {
    async getBrowseFeed() {
      const feed = await http.request<{
        rooms: RoomDto[];
        trending: SongDto[];
        new_albums: AlbumDto[];
      }>('analytics/browse/');
      const names = await artistNames.resolve([
        ...feed.rooms.map((room) => room.host),
        ...feed.trending.map((song) => song.artist),
        ...feed.new_albums.map((album) => album.artist),
      ]);
      return {
        liveRooms: feed.rooms
          .map((room) => toRoom(room, names))
          .sort((a, b) => b.listenerCount - a.listenerCount),
        trendingSongs: feed.trending.map((song) => toSong(song, names)),
        newReleases: feed.new_albums.map((album) => toAlbum(album, names)),
      };
    },

    async search(query) {
      const found = await http.request<{
        songs: { results: SongDto[] };
        albums: { results: AlbumDto[] };
        artists: { results: ArtistDto[] };
        rooms: { results: RoomDto[] };
      }>('search/', { query: { q: query.trim().slice(0, MAX_QUERY), limit: SEARCH_LIMIT } });
      const names = await artistNames.resolve([
        ...found.songs.results.map((song) => song.artist),
        ...found.albums.results.map((album) => album.artist),
        ...found.rooms.results.map((room) => room.host),
      ]);
      return {
        songs: found.songs.results.map((song) => toSong(song, names)),
        albums: found.albums.results.map((album) => toAlbum(album, names)),
        artists: found.artists.results.map(toArtist),
        rooms: found.rooms.results.map((room) => toRoom(room, names)),
      };
    },

    async getSongs(ids) {
      const found = await mapLimit(ids.filter(isServerId), REQUEST_LIMIT, async (id) => {
        try {
          return await http.request<SongDto>(`catalogue/songs/${id}/`);
        } catch (error) {
          if (error instanceof ApiError && error.status === 404) return null;
          throw error;
        }
      });
      const songs = found.filter((song): song is SongDto => song !== null);
      const names = await artistNames.resolve(songs.map((song) => song.artist));
      return songs.map((song) => toSong(song, names));
    },

    async getAlbum(albumId) {
      if (!isServerId(albumId)) throw new ApiError(404, 'not_found', 'Album not found.');
      const dto = await http.request<AlbumDto & { songs: SongDto[] }>(
        `catalogue/albums/${albumId}/`,
      );
      const names = await artistNames.resolve([dto.artist, ...dto.songs.map((s) => s.artist)]);
      const songs = dto.songs.map((song) => toSong(song, names, dto.cover));
      return {
        album: toAlbum(
          dto,
          names,
          songs.map((song) => song.id),
        ),
        songs,
      };
    },
  };
}
