/** Room shapes shared by the REST calls and the socket. */
import type { Room, RoomMessage, RoomUser, Song } from '@/types/models';
import { toId } from './adapters';
import type { People } from './artistNames';
import type { PersonRef } from './catalogAdapters';

export interface RoomPageDto {
  id: number;
  name: string;
  host: PersonRef;
  participant_count: number;
  current_song: { id: number; title: string } | null;
  is_private: boolean;
  auto_approve: boolean;
  invite_token: string | null;
  created_at: string;
}

export interface MessageDto {
  id: number;
  kind: string;
  author: PersonRef | null;
  /** Whispers only; left out by a server without them. */
  recipient?: PersonRef | null;
  text: string;
  song: { id: number; title: string } | null;
  request_status: 'pending' | 'queued' | 'rejected' | null;
  created_at: string;
}

/** A song known only by id and title. */
export const toBareSong = (dto: {
  id: number;
  title: string;
  duration_seconds?: number | null;
}): Song => ({
  id: toId(dto.id),
  title: dto.title,
  artistId: '',
  artistName: '',
  albumId: null,
  coverUrl: null,
  durationMs: (dto.duration_seconds ?? 0) * 1000,
  audioUrl: '',
});

export type GetSongs = (ids: string[]) => Promise<Song[]>;

/** Fills in artists and covers, which rooms do not send; kept bare if that fails. */
export async function withSongDetails(
  songs: Parameters<typeof toBareSong>[0][],
  getSongs: GetSongs,
): Promise<Song[]> {
  if (songs.length === 0) return [];
  const found = await getSongs(songs.map((song) => toId(song.id))).catch(() => [] as Song[]);
  return songs.map((song) => found.find((s) => s.id === toId(song.id)) ?? toBareSong(song));
}

export const toRoomUser = async (person: PersonRef, people: People): Promise<RoomUser> => ({
  id: toId(person.id),
  ...(await people.card(person)),
});

export const toRoomPage = async (dto: RoomPageDto, people: People): Promise<Room> => ({
  id: toId(dto.id),
  name: dto.name,
  hostId: toId(dto.host.id),
  hostName: (await people.card(dto.host)).displayName,
  visibility: dto.is_private ? 'private' : 'public',
  autoApprove: dto.auto_approve,
  listenerCount: dto.participant_count,
  currentSong: dto.current_song && toBareSong(dto.current_song),
  createdAt: dto.created_at,
});

export const toMessage = async (
  dto: MessageDto,
  people: People,
  getSongs: GetSongs,
): Promise<RoomMessage> => {
  const kind =
    dto.kind === 'request' || dto.kind === 'system' || dto.kind === 'whisper' ? dto.kind : 'chat';
  return {
    id: toId(dto.id),
    kind,
    author: dto.author && (await toRoomUser(dto.author, people)),
    text: dto.text,
    ...(dto.recipient && { to: await toRoomUser(dto.recipient, people) }),
    ...(dto.song && { song: (await withSongDetails([dto.song], getSongs))[0] }),
    ...(dto.request_status && { requestStatus: dto.request_status }),
    sentAt: dto.created_at,
  };
};
