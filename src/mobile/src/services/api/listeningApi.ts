/** Listening events and history. */
import { ListeningRejectedError } from '../listeningOutbox';
import type { HistoryPage, ListeningReport } from '../listeningService';
import { isServerId, toId } from './adapters';
import type { ArtistNames } from './artistNames';
import { toSong, type SongDto } from './catalogAdapters';
import { ApiError } from './errors';
import type { HttpClient } from './httpClient';

/** Answers that will not change however often the event is sent. */
const REFUSED = [400, 403, 404];

interface HistoryDto {
  next: string | null;
  results: { id: number; played_at: string; context: string; song: SongDto }[];
}

const eventType = (event: ListeningReport) =>
  event.started ? 'play' : event.skipped ? 'skip' : 'complete';

export function createApiListeningService(http: HttpClient, artistNames: ArtistNames) {
  return {
    async send(event: ListeningReport): Promise<void> {
      if (!isServerId(event.songId)) throw new ListeningRejectedError('Unknown song.');
      try {
        await http.request('analytics/events/', {
          method: 'POST',
          body: {
            client_event_id: event.eventId,
            song: Number(event.songId),
            event_type: eventType(event),
            position_seconds: Math.floor(event.durationListenedMs / 1000),
            room: event.roomId && isServerId(event.roomId) ? Number(event.roomId) : null,
          },
        });
      } catch (error) {
        if (error instanceof ApiError && REFUSED.includes(error.status ?? 0)) {
          throw new ListeningRejectedError(error.message);
        }
        throw error;
      }
    },

    async getHistory(cursor?: string): Promise<HistoryPage> {
      const page = await http.request<HistoryDto>('analytics/history/', {
        query: cursor ? { cursor } : undefined,
      });
      const names = await artistNames.resolve(page.results.map((item) => item.song.artist));
      // Only the cursor is taken: the server may sit behind a proxy and name itself wrongly.
      const next = page.next?.match(/[?&]cursor=([^&]+)/)?.[1];
      return {
        items: page.results.map((item) => {
          const song = toSong(item.song, names);
          return {
            id: toId(item.id),
            song,
            roomId: null,
            inRoom: item.context === 'room',
            startedAt: item.played_at,
            // The server keeps neither of these for its history.
            durationListenedMs: song.durationMs,
            skipped: false,
          };
        }),
        nextCursor: next ? decodeURIComponent(next) : null,
      };
    },
  };
}
