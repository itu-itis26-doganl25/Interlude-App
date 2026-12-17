/** Listening rooms over REST. */
import { ROOM_NAME_MAX, ROOM_NAME_MIN, RoomError, type RoomService } from '../roomService';
import { isServerId } from './adapters';
import type { People } from './artistNames';
import { ApiError } from './errors';
import type { HttpClient } from './httpClient';
import { mapLimit, REQUEST_LIMIT } from './mapLimit';
import {
  toMessage,
  toRoomPage,
  type GetSongs,
  type MessageDto,
  type RoomPageDto,
} from './roomAdapters';

/** A bound, so a very long list cannot keep the screen loading. */
const MAX_PAGES = 5;

const gone = () => new RoomError('room_not_found', 'This room no longer exists.');

function toRoomError(error: unknown): unknown {
  if (!(error instanceof ApiError)) return error;
  if (error.code === 'room_private') {
    return new RoomError('room_private', 'You need an invite link to join this room.');
  }
  if (error.code === 'room_banned') {
    return new RoomError('room_banned', 'You are banned from this room.');
  }
  if (error.status === 404) return gone();
  if (error.status === 409) return new RoomError('room_full', 'This room is full.');
  return error;
}

const invalidName = () =>
  new RoomError(
    'invalid_name',
    `Room names must be ${ROOM_NAME_MIN} to ${ROOM_NAME_MAX} characters.`,
  );

export function createApiRoomService(
  http: HttpClient,
  people: People,
  getSongs: GetSongs,
): RoomService {
  /** A request about one room; its failures become room errors. */
  const ofRoom = async <T>(roomId: string, task: () => Promise<T>): Promise<T> => {
    if (!isServerId(roomId)) throw gone();
    try {
      return await task();
    } catch (error) {
      throw toRoomError(error);
    }
  };

  const page = (roomId: string, invite?: string) =>
    http.request<RoomPageDto>(`rooms/${roomId}/`, { query: { invite } });

  return {
    async listRooms() {
      const results: RoomPageDto[] = [];
      for (let page = 1; page <= MAX_PAGES; page++) {
        const body = await http.request<{ next?: string | null; results: RoomPageDto[] }>('rooms/', {
          query: { page },
        });
        results.push(...body.results);
        if (!body.next) break;
      }
      const rooms = await mapLimit(results, REQUEST_LIMIT, (dto) => toRoomPage(dto, people));
      return rooms.sort((a, b) => b.listenerCount - a.listenerCount);
    },

    async createRoom({ name, visibility, autoApprove }) {
      const trimmed = name.trim();
      if (trimmed.length < ROOM_NAME_MIN || trimmed.length > ROOM_NAME_MAX) throw invalidName();
      try {
        const dto = await http.request<RoomPageDto>('rooms/', {
          method: 'POST',
          body: {
            name: trimmed,
            is_private: visibility === 'private',
            auto_approve: visibility === 'public' ? true : autoApprove,
          },
        });
        return toRoomPage(dto, people);
      } catch (error) {
        if (error instanceof ApiError && error.fields?.name) throw invalidName();
        throw error;
      }
    },

    getRoom: (roomId, invite) =>
      ofRoom(roomId, async () => toRoomPage(await page(roomId, invite), people)),

    join: (roomId, invite) =>
      ofRoom(roomId, async () => {
        const answer = await http.request<{ status?: string; request_id?: number }>(
          `rooms/${roomId}/join/`,
          { method: 'POST', body: invite ? { invite } : {} },
        );
        return answer.status === 'pending'
          ? { status: 'pending' as const, requestId: String(answer.request_id) }
          : { status: 'joined' as const };
      }),

    getMessages: (roomId) =>
      ofRoom(roomId, async () => {
        const { results } = await http.request<{ results: MessageDto[] }>(
          `rooms/${roomId}/messages/`,
        );
        const messages = await mapLimit(results, REQUEST_LIMIT, (dto) =>
          toMessage(dto, people, getSongs),
        );
        // The server sends the newest first.
        return messages.reverse();
      }),

    getInviteLink: (roomId) =>
      ofRoom(roomId, async () => {
        const { invite_token: token, is_private: isPrivate } = await page(roomId);
        if (isPrivate && !token) {
          throw new RoomError('not_host', 'Only the host can share the invite link.');
        }
        const link = `interlude://room/${roomId}`;
        return token ? `${link}?invite=${token}` : link;
      }),
  };
}
