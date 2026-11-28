export type UserRole = 'listener' | 'musician';

export interface User {
  id: string;
  email: string;
  displayName: string;
  avatarUrl: string | null;
  role: UserRole;
  createdAt: string; // ISO 8601
}

export interface Album {
  id: string;
  title: string;
  artistId: string;
  artistName: string;
  coverUrl: string | null;
  releaseDate: string;
  songIds: string[];
}

export interface Song {
  id: string;
  title: string;
  artistId: string;
  artistName: string;
  albumId: string | null;
  coverUrl: string | null;
  durationMs: number;
  audioUrl: string;
  playCount: number;
}

export interface Room {
  id: string;
  name: string;
  hostId: string;
  hostName: string;
  currentSongId: string | null;
  listenerCount: number;
  isLive: boolean;
  createdAt: string;
}

export interface ListeningEvent {
  id: string;
  userId: string;
  songId: string;
  roomId: string | null;
  startedAt: string;
  durationListenedMs: number;
}

export interface Playlist {
  id: string;
  name: string;
  ownerId: string;
  coverUrl: string | null;
  songIds: string[];
  createdAt: string;
}

export type RoomVisibility = 'public' | 'private';

export interface Room {
  id: string; name: string; hostId: string; hostName: string;
  visibility: RoomVisibility; autoApprove: boolean;
  listenerCount: number; currentSong: Song | null; createdAt: string;
}

export type RoomUser = Pick<User, 'id' | 'displayName' | 'avatarUrl'>;
export interface RoomMember { user: RoomUser; joinedAt: string } // host: user.id === room.hostId
export interface JoinRequest { id: string; user: RoomUser; requestedAt: string }

export type RoomMessageKind = 'chat' | 'whisper' | 'request' | 'system';
export type RequestStatus = 'pending' | 'queued' | 'rejected';
export interface RoomMessage {
  id: string; kind: RoomMessageKind;
  author: RoomUser | null;        // system: null
  to?: RoomUser;                  // whisper
  text: string; song?: Song;      // request
  requestStatus?: RequestStatus; sentAt: string;
}

export interface RoomPlayback {
  song: Song | null; isPlaying: boolean;
  positionMs: number; updatedAt: string; serverTime: string;
}

export interface RoomState {
  room: Room; members: RoomMember[]; queue: Song[];
  playback: RoomPlayback;
  joinRequests: JoinRequest[];    // yalnızca host'a dolu gelir
}