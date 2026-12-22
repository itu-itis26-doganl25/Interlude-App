// Owner: B (Lara Doğan). Room API integration (WBS-9.2).

import { api } from '../../lib/api/client';

export interface RoomUser {
  id: number;
  username: string;
  /** Sent for participants (the list shows their picture). */
  display_name?: string;
  avatar_url?: string | null;
}

export interface RoomSong {
  id: number;
  title: string;
}

export interface RoomParticipant {
  user: RoomUser;
  joined_at: string;
  /** The host made them a co-host: they control the music too. */
  is_cohost?: boolean;
}

/** What a room plays, for room cards (GET /api/rooms/ and the home feed). */
export interface RoomNowPlaying {
  /** The song's cover, else its album's; null when there is none. */
  cover: string | null;
  artist: string;
  duration_seconds: number | null;
  /** Where the song was when the list was loaded. */
  position_seconds: number;
  is_playing: boolean;
}

export interface Room {
  id: number;
  name: string;
  /** Optional line from the host; empty when not given (max 200). */
  description?: string;
  host: RoomUser;
  participant_count: number;
  capacity: number;
  current_song: RoomSong | null;
  /** Cover, artist and position of the current song; null without one. */
  now_playing?: RoomNowPlaying | null;
  is_private: boolean;
  auto_approve: boolean;
  invite_token: string | null;
  created_at: string;
}

export interface RoomDetail extends Room {
  participants: RoomParticipant[];
}

export interface MediaAccess {
  url: string;
  token: string;
  expires_at: string;
}

export interface RoomWithMedia extends RoomDetail {
  media: MediaAccess | null;
}

export interface PendingJoin {
  status: 'pending';
  request_id: number;
}

export interface RoomListResponse {
  count: number;
  next: string | null;
  previous: string | null;
  results: Room[];
}

export const roomsApi = {
  async list(page = 1, search = ''): Promise<RoomListResponse> {
    const response = await api.get<Room[] | RoomListResponse>(
      'rooms/',
      { query: { page, search: search.trim() || undefined } },
    );

    if (Array.isArray(response)) {
      return {
        count: response.length,
        next: null,
        previous: null,
        results: response,
      };
    }

    return response;
  },

  get: (id: string | number, invite?: string) =>
    api.get<RoomDetail>(`rooms/${id}/`, {
      query: { invite },
    }),

  create: (name: string, isPrivate = false, autoApprove = true, description = '') =>
    api.post<RoomWithMedia>('rooms/', {
      name,
      ...(description ? { description } : {}),
      ...(isPrivate ? { is_private: true, auto_approve: autoApprove } : {}),
    }),

  join: (id: string | number, invite?: string) =>
    api.post<RoomWithMedia | PendingJoin>(
      `rooms/${id}/join/`,
      invite ? { invite } : {},
    ),

  regenerateInvite: (id: string | number) =>
    api.post<{ invite_token: string }>(
      `rooms/${id}/invite-token/`,
    ),

  cancelJoin: (id: string | number) =>
    api.delete<void>(`rooms/${id}/join/`),

  leave: (id: string | number) =>
    api.post<void>(`rooms/${id}/leave/`),

  /** A fresh media server token for the room's audio (participants only). */
  mediaToken: (id: string | number) =>
    api.post<MediaAccess>(`rooms/${id}/media-token/`),

  /** Older chat messages, newest first (WBS-10.2). */
  messages: (id: string | number, before?: number) =>
    api.get<ChatHistory>(`rooms/${id}/messages/`, { query: { before } }),
};

/**
 * A chat message (WBS-10.2). `author` is null for system lines; whispers
 * (WBS-10.5) have a `recipient` and only reach their two parties.
 */
export interface ChatMessage {
  id: number;
  kind: 'text' | 'system' | 'request' | 'whisper';
  author: RoomUser | null;
  recipient?: RoomUser | null;
  text: string;
  song: RoomSong | null;
  request_status: 'pending' | 'queued' | 'rejected' | null;
  /** The message this one answers, quoted above it; null when it was deleted. */
  reply_to?: ChatReply | null;
  created_at: string;
}

/** The message a reply answers: who wrote it and what it said. */
export interface ChatReply {
  id: number;
  kind: ChatMessage['kind'];
  author: RoomUser | null;
  text: string;
  song?: RoomSong | null;
}

export interface ChatHistory {
  results: ChatMessage[];
  next_before: number | null;
}

/** The snapshot carries the last this-many messages. */
export const CHAT_PAGE_SIZE = 50;
export const CHAT_MAX_LENGTH = 500;
export const ROOM_DESCRIPTION_MAX_LENGTH = 200;

export interface JoinRequest {
  id: number;
  user: RoomUser;
  created_at: string;
}

export interface QueuedSong {
  id: number;
  song: RoomSong;
  requested_by: RoomUser | null;
  added_at: string;
}

export interface RoomSnapshot extends RoomDetail {
  queue?: QueuedSong[];
  pending_requests?: JoinRequest[];
  pending_song_requests?: ChatMessage[];
  recent_messages?: ChatMessage[];
}
