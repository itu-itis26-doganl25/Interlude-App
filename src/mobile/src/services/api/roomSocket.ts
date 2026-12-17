/**
 * The live connection to a room. No expo or react-native imports, so the web can use it too.
 * The protocol is in the backend's apps/rooms/README.md; whispers, kick and ban follow
 * PR #156 and answer 'unsupported' on a server without it.
 */
import type {
  ConnectionStatus,
  RoomCommand,
  RoomConnection,
  RoomEvent,
} from '../roomConnection';
import type { RoomAudio, RoomAudioState } from '../roomAudio';
import type { RoomErrorCode } from '../roomService';
import type { RoomPlayback, Song } from '@/types/models';
import { isServerId, toId } from './adapters';
import { ApiError } from './errors';
import type { People } from './artistNames';
import type { PersonRef } from './catalogAdapters';
import type { HttpClient } from './httpClient';
import {
  toBareSong,
  toMessage,
  toRoomPage,
  toRoomUser,
  type MessageDto,
  type RoomPageDto,
} from './roomAdapters';

/** Keeps proxies from closing a quiet socket. */
const PING_MS = 25_000;
const RETRY_MS = [1000, 2000, 4000, 8000, 16_000, 30_000];

const NOT_LOGGED_IN = 4401;
const NOT_A_PARTICIPANT = 4403;
const ROOM_GONE = 4404;

const ERRORS: Record<string, RoomErrorCode> = {
  not_host: 'not_host',
  room_full: 'room_full',
  slow_down: 'slow_down',
  queue_empty: 'queue_empty',
  already_requested: 'already_requested',
  song_unavailable: 'song_unavailable',
  media_unavailable: 'media_unavailable',
  unknown_type: 'unsupported',
};

export interface Socket {
  send(data: string): void;
  close(): void;
  onopen: (() => void) | null;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code?: number }) => void) | null;
}

interface SongDto {
  id: number;
  title: string;
  duration_seconds?: number | null;
}

interface SnapshotDto extends RoomPageDto {
  participants: { user: PersonRef; joined_at: string }[];
  playback: { song: SongDto | null; playing: boolean };
  queue?: { song: SongDto }[];
  pending_song_requests?: MessageDto[];
  pending_requests?: { id: number; user: PersonRef; created_at: string }[];
}

export function createSocketRoomConnection({
  baseUrl,
  http,
  people,
  getSongs,
  audio,
  openSocket = (url) => new WebSocket(url) as unknown as Socket,
}: {
  /** The server's http(s) address without /api. */
  baseUrl: string | undefined;
  http: HttpClient;
  people: People;
  /** Fills in artists and covers, which the room does not send. */
  getSongs: (ids: string[]) => Promise<Song[]>;
  openSocket?: (url: string) => Socket;
  /** Without it there is no sound and no playback position. */
  audio?: RoomAudio;
}): RoomConnection {
  const eventListeners = new Set<(event: RoomEvent) => void>();
  const statusListeners = new Set<(status: ConnectionStatus) => void>();
  const emit = (event: RoomEvent) => eventListeners.forEach((listener) => listener(event));
  const report = (status: ConnectionStatus) =>
    statusListeners.forEach((listener) => listener(status));

  let roomId = '';
  let socket: Socket | null = null;
  let isOpen = false;
  /** Grows on every connect and disconnect; older work is dropped. */
  let generation = 0;
  let token: string | null = null;
  let retries = 0;
  let retryTimer: ReturnType<typeof setTimeout> | null = null;
  let pingTimer: ReturnType<typeof setInterval> | null = null;
  /** Waiting for the host to let us in. */
  let waiting = false;
  /** This socket has shown us the room. */
  let inRoom = false;
  let hasBeenInRoom = false;
  let rejoined = false;
  /** Frames are handled one after another, although names are looked up on the way. */
  let work: Promise<void> = Promise.resolve();

  let hostId = '';
  let isHost = false;
  let hasSong = false;
  /** The loaded song as the screen knows it, and what the media server says about it. */
  let song: Song | null = null;
  let playing = false;
  let heard: RoomAudioState | null = null;
  let queueLength = 0;
  /** Songs the host picked while something was playing: requested, then approved at once. */
  const ownPicks = new Set<string>();

  const frame = (type: string, payload: object = {}) => {
    if (isOpen) socket?.send(JSON.stringify({ type, payload }));
  };

  const stopTimers = () => {
    if (retryTimer) clearTimeout(retryTimer);
    if (pingTimer) clearInterval(pingTimer);
    retryTimer = null;
    pingTimer = null;
  };

  const withDetails = async (songs: SongDto[]): Promise<Song[]> => {
    const found = await getSongs(songs.map((song) => toId(song.id))).catch(() => [] as Song[]);
    return songs.map((song) => found.find((s) => s.id === toId(song.id)) ?? toBareSong(song));
  };

  const playbackNow = (positionMs: number): RoomPlayback => {
    const now = new Date().toISOString();
    return { song, isPlaying: playing, positionMs, updatedAt: now, serverTime: now };
  };

  const toPlayback = async (dto: SongDto | null, isPlaying: boolean): Promise<RoomPlayback> => {
    const [detailed] = dto ? await withDetails([dto]) : [];
    song = detailed
      ? { ...detailed, durationMs: detailed.durationMs || toBareSong(dto!).durationMs }
      : null;
    playing = isPlaying;
    // Only the media server knows the position.
    return playbackNow(heard && heard.songId === song?.id ? heard.positionMs : 0);
  };

  /** Within this much of the end, a stop means the song is over. */
  const END_MS = 2000;

  const hearAudio = (state: RoomAudioState) => {
    // The socket announces the song; until then this is about another one.
    if (!song || state.songId !== song.id) return;
    const previous = heard?.songId === song.id ? heard : null;
    heard = state;
    playing = state.playing;
    if (!song.durationMs) song = { ...song, durationMs: state.durationMs };
    emit({ type: 'play_state', playback: playbackNow(state.positionMs) });

    const ended =
      previous?.playing &&
      !state.playing &&
      state.positionMs === 0 &&
      previous.durationMs - previous.positionMs <= END_MS;
    if (ended && isHost && queueLength > 0) frame('playback.next');
  };

  const system = (text: string): RoomEvent => ({
    type: 'message',
    message: {
      id: `system-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      kind: 'system',
      author: null,
      text,
      sentAt: new Date().toISOString(),
    },
  });

  /** Turns one server message into events. `emitLive` drops them after a disconnect. */
  const handle = async (type: string, payload: any, emitLive: (event: RoomEvent) => void) => {
    switch (type) {
      case 'room.snapshot': {
        const dto = payload as SnapshotDto;
        const [room, members, queue, playback, joinRequests, requests] = await Promise.all([
          toRoomPage(dto, people),
          Promise.all(
            dto.participants.map(async (p) => ({
              user: await toRoomUser(p.user, people),
              joinedAt: p.joined_at,
            })),
          ),
          withDetails((dto.queue ?? []).map((item) => item.song)),
          toPlayback(dto.playback.song, dto.playback.playing),
          Promise.all(
            (dto.pending_requests ?? []).map(async (r) => ({
              id: toId(r.id),
              user: await toRoomUser(r.user, people),
              requestedAt: r.created_at,
            })),
          ),
          Promise.all((dto.pending_song_requests ?? []).map((m) => toMessage(m, people))),
        ]);
        hostId = room.hostId;
        // Only the host is told who is waiting.
        isHost = dto.pending_requests !== undefined;
        hasSong = !!playback.song;
        queueLength = queue.length;
        inRoom = true;
        hasBeenInRoom = true;
        waiting = false;
        rejoined = false;
        retries = 0;
        report('open');
        emitLive({ type: 'snapshot', state: { room, members, queue, playback, joinRequests } });
        requests.forEach((message) => emitLive({ type: 'message', message }));
        audio?.connect(roomId, hearAudio);
        return;
      }
      case 'chat.message': {
        const message = await toMessage(payload.message, people);
        emitLive({ type: 'message', message });
        const song = message.song;
        if (message.kind === 'request' && message.author?.id === hostId && song) {
          if (ownPicks.delete(song.id)) {
            frame('song_request.approve', { request_id: Number(message.id) });
          }
        }
        return;
      }
      case 'song_request.updated':
        emitLive({ type: 'message_updated', message: await toMessage(payload.message, people) });
        return;
      case 'queue.changed': {
        const queue = await withDetails(payload.queue.map((item: { song: SongDto }) => item.song));
        queueLength = queue.length;
        emitLive({ type: 'queue_updated', queue });
        return;
      }
      case 'playback.changed': {
        const playback = await toPlayback(payload.song, payload.playing);
        hasSong = !!playback.song;
        emitLive({ type: 'play_state', playback });
        return;
      }
      case 'participant.joined': {
        const user = await toRoomUser(payload.user, people);
        emitLive({ type: 'member_joined', member: { user, joinedAt: payload.joined_at } });
        emitLive(system(`${user.displayName} joined.`));
        return;
      }
      case 'participant.left': {
        const user = await toRoomUser(payload.user, people);
        emitLive({ type: 'member_left', userId: user.id });
        // For a kick or ban the server writes the chat line itself.
        if (!payload.reason) emitLive(system(`${user.displayName} left.`));
        return;
      }
      case 'host.changed': {
        const host = await toRoomUser(payload.host, people);
        hostId = host.id;
        // A new host gets a snapshot right after.
        isHost = false;
        emitLive({ type: 'host_changed', hostId: host.id, hostName: host.displayName });
        emitLive(system(`${host.displayName} is the host now.`));
        return;
      }
      case 'room.removed':
        audio?.disconnect();
        emitLive({ type: payload.banned ? 'banned' : 'kicked' });
        return;
      case 'room.closed':
        emitLive({ type: 'room_ended' });
        return;
      case 'join_request.pending':
        waiting = true;
        return;
      case 'join_request.approved':
        waiting = false;
        emitLive({ type: 'join_approved' });
        return;
      case 'join_request.declined':
        waiting = false;
        emitLive({ type: 'join_declined' });
        return;
      case 'join_request.created': {
        const { id, user, created_at } = payload.request;
        emitLive({
          type: 'join_requested',
          request: {
            id: toId(id),
            user: await toRoomUser(user, people),
            requestedAt: created_at,
          },
        });
        return;
      }
      case 'join_request.resolved':
        emitLive({ type: 'join_request_removed', requestId: toId(payload.request_id) });
        return;
      case 'error':
        emitLive({ type: 'error', code: ERRORS[payload.code] ?? 'failed' });
    }
  };

  const retryLater = (current: number) => {
    report('reconnecting');
    const delay = RETRY_MS[Math.min(retries, RETRY_MS.length - 1)];
    retries += 1;
    retryTimer = setTimeout(() => void open(current), delay);
  };

  const handleClose = async (current: number, code: number | undefined, wasInRoom: boolean) => {
    if (current !== generation) return;
    // A dropped socket keeps the sound; a room we are out of does not.
    if (code === ROOM_GONE || code === NOT_A_PARTICIPANT) audio?.disconnect();
    if (code === ROOM_GONE) {
      emit({ type: 'room_ended' });
      return;
    }
    if (code === NOT_LOGGED_IN) {
      token = await http.accessToken(token ?? undefined).catch(() => token);
      if (current === generation && token) retryLater(current);
      return;
    }
    if (code === NOT_A_PARTICIPANT) {
      // A socket that saw the room was closed because we left, maybe on another device.
      if (wasInRoom) emit({ type: 'kicked', reason: 'You left this room on another device.' });
      // Away for too long: join again, once.
      else if (hasBeenInRoom && !rejoined) {
        rejoined = true;
        try {
          await http.request(`rooms/${roomId}/join/`, { method: 'POST', body: {} });
          if (current === generation) retryLater(current);
        } catch (error) {
          if (current !== generation) return;
          const banned = error instanceof ApiError && error.code === 'room_banned';
          emit({ type: banned ? 'banned' : 'room_ended' });
        }
      }
      return;
    }
    retryLater(current);
  };

  async function open(current: number) {
    token = await http.accessToken().catch(() => null);
    if (current !== generation || !token || !baseUrl) return;
    const address = baseUrl.replace(/\/+$/, '').replace(/^http/, 'ws');
    const next = openSocket(`${address}/ws/rooms/${roomId}/?token=${encodeURIComponent(token)}`);
    socket = next;
    inRoom = false;

    const emitLive = (event: RoomEvent) => {
      if (current === generation) emit(event);
    };
    next.onopen = () => {
      if (current !== generation) return;
      isOpen = true;
      pingTimer = setInterval(() => frame('ping'), PING_MS);
    };
    next.onmessage = ({ data }) => {
      let message: { type?: string; payload?: unknown };
      try {
        message = JSON.parse(String(data));
      } catch {
        return;
      }
      work = work
        .then(() => handle(message.type ?? '', message.payload, emitLive))
        .catch(() => {});
    };
    next.onclose = ({ code }) => {
      if (current !== generation) return;
      isOpen = false;
      stopTimers();
      // After the frames that came before it.
      work = work.then(() => handleClose(current, code, inRoom)).catch(() => {});
    };
  }

  const send = (command: RoomCommand) => {
    switch (command.type) {
      case 'chat':
        frame('chat.send', { text: command.text });
        return;
      case 'whisper':
        frame('chat.whisper', { to: Number(command.toUserId), text: command.text });
        return;
      case 'kick':
        frame('participant.kick', { user_id: Number(command.userId) });
        return;
      case 'ban':
        frame('participant.ban', { user_id: Number(command.userId) });
        return;
      case 'request_song':
        frame('song_request.create', { song_id: Number(command.songId) });
        return;
      case 'add_song':
        if (!hasSong && queueLength === 0) {
          frame('playback.load', { song_id: Number(command.songId) });
        } else {
          ownPicks.add(command.songId);
          frame('song_request.create', { song_id: Number(command.songId) });
        }
        return;
      case 'resolve_request':
        frame(command.approve ? 'song_request.approve' : 'song_request.reject', {
          request_id: Number(command.messageId),
        });
        return;
      case 'resolve_join':
        frame(command.approve ? 'join_request.approve' : 'join_request.decline', {
          request_id: Number(command.requestId),
        });
        return;
      case 'play':
        frame('playback.play');
        return;
      case 'pause':
        frame('playback.pause');
        return;
      case 'skip':
        frame('playback.next');
        return;
      case 'leave':
        if (isOpen) frame('room.leave');
        else http.request(`rooms/${roomId}/leave/`, { method: 'POST' }).catch(() => {});
        return;
    }
  };

  return {
    features: { whisper: true, moderation: true, position: !!audio },

    connect(id) {
      if (!isServerId(id)) return;
      generation += 1;
      roomId = id;
      retries = 0;
      hasBeenInRoom = false;
      report('connecting');
      void open(generation);
    },

    send,

    disconnect() {
      generation += 1;
      stopTimers();
      // Someone who stops waiting must not be let in later.
      if (waiting) {
        http.request(`rooms/${roomId}/join/`, { method: 'DELETE' }).catch(() => {});
      }
      waiting = false;
      isOpen = false;
      socket?.close();
      audio?.disconnect();
      heard = null;
      song = null;
      socket = null;
      report('closed');
    },

    onEvent(listener) {
      eventListeners.add(listener);
      return () => {
        eventListeners.delete(listener);
      };
    },

    onStatus(listener) {
      statusListeners.add(listener);
      return () => {
        statusListeners.delete(listener);
      };
    },
  };
}
