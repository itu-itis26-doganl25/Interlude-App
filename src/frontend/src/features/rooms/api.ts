// Owner: B (Lara Doğan). Room API integration (WBS-9.2).

import { api } from '../../lib/api/client';

export interface RoomUser {
  id: number;
  username: string;
}

export interface RoomSong {
  id: number;
  title: string;
}

export interface RoomParticipant {
  user: RoomUser;
  joined_at: string;
}

export interface Room {
  id: number;
  name: string;
  host: RoomUser;
  participant_count: number;
  capacity: number;
  current_song: RoomSong | null;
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

  create: (name: string, isPrivate = false, autoApprove = true) =>
    api.post<RoomWithMedia>(
      'rooms/',
      isPrivate
        ? { name, is_private: true, auto_approve: autoApprove }
        : { name },
    ),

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
};

export interface JoinRequest {
  id: number;
  user: RoomUser;
  created_at: string;
}

export interface RoomSnapshot extends RoomDetail {
  pending_requests?: JoinRequest[];
}
