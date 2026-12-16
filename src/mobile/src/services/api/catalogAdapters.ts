/** Catalogue and room shapes to app models. */
import type { Album, Room, Song, User } from '@/types/models';
import { toId } from './adapters';

export interface PersonRef {
  id: number;
  username: string;
}

/** Display names by user id; the username is shown for anyone missing. */
export type Names = Map<number, string>;

export interface SongDto {
  id: number;
  title: string;
  artist: PersonRef;
  album: number | null;
  cover: string | null;
  duration_seconds: number | null;
}

export interface AlbumDto {
  id: number;
  title: string;
  artist: PersonRef;
  cover: string | null;
  release_date: string | null;
  song_count: number;
}

export interface RoomDto {
  id: number;
  name: string;
  host: PersonRef;
  participant_count: number;
  current_song: { id: number; title: string } | null;
  /** Left out by search results. */
  auto_approve?: boolean;
  created_at?: string;
}

export interface ArtistDto {
  id: number;
  username: string;
  display_name: string;
  avatar_url: string | null;
}

const nameOf = (person: PersonRef, names: Names) => names.get(person.id) ?? person.username;

export const toSong = (dto: SongDto, names: Names, fallbackCover: string | null = null): Song => ({
  id: toId(dto.id),
  title: dto.title,
  artistId: toId(dto.artist.id),
  artistName: nameOf(dto.artist, names),
  albumId: dto.album === null ? null : toId(dto.album),
  coverUrl: dto.cover ?? fallbackCover,
  durationMs: (dto.duration_seconds ?? 0) * 1000,
  // Playback asks for a time-limited URL when it needs one.
  audioUrl: '',
});

export const toAlbum = (dto: AlbumDto, names: Names, songIds: string[] = []): Album => ({
  id: toId(dto.id),
  title: dto.title,
  artistId: toId(dto.artist.id),
  artistName: nameOf(dto.artist, names),
  coverUrl: dto.cover,
  releaseDate: dto.release_date,
  trackCount: dto.song_count,
  songIds,
});

/** A public room from a list; the server only tells the title of its song. */
export const toRoom = (dto: RoomDto, names: Names): Room => ({
  id: toId(dto.id),
  name: dto.name,
  hostId: toId(dto.host.id),
  hostName: nameOf(dto.host, names),
  visibility: 'public',
  autoApprove: dto.auto_approve ?? true,
  listenerCount: dto.participant_count,
  createdAt: dto.created_at ?? '',
  currentSong: dto.current_song && {
    id: toId(dto.current_song.id),
    title: dto.current_song.title,
    artistId: '',
    artistName: '',
    albumId: null,
    coverUrl: null,
    durationMs: 0,
    audioUrl: '',
  },
});

export const toArtist = (dto: ArtistDto): User => ({
  id: toId(dto.id),
  email: '',
  displayName: dto.display_name || dto.username,
  avatarUrl: dto.avatar_url,
  role: 'musician',
  createdAt: '',
});
