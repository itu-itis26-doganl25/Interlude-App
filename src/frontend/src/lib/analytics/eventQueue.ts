/**
 * Listening-event queue (WBS-12.1 / 12.3, FR-35, FR-53, UC-15 A1).
 *
 * Playback needs a connection (there is no offline playback), so events only
 * pile up during short disconnects or server errors. Every event is written to a
 * persistent buffer first and then sent, oldest first, to `POST analytics/events/`.
 * If sending fails the events stay buffered and are retried on the next flush (the
 * `online` event, the next tracked event, or an app restart). Each event carries a
 * client_event_id, so resending after a lost response never creates duplicates.
 *
 * Usage in the player (WBS-8.2):
 *   const queue = createEventQueue({ userId: session.userId });
 *   // on logout: stop(); clearAnalyticsStorage(session.userId);
 *   const stop = queue.start();            // once, e.g. in the player provider
 *   queue.track({ song: 12, event_type: 'play', position_seconds: 0 });
 */
import { ApiError, api } from '../api/client';

export type ListeningEventType = 'play' | 'skip' | 'complete';

export interface ListeningEventInput {
  song: number;
  event_type: ListeningEventType;
  position_seconds?: number;
  /** Listening room id; omit for individual playback. */
  room?: number | null;
}

export interface QueuedEvent extends ListeningEventInput {
  client_event_id: string;
}

/** Sends one event; resolves once the server stored it (201) or already had it (200). */
export type SendEvent = (
  event: QueuedEvent,
  signal?: AbortSignal,
) => Promise<void>;

export interface EventQueueOptions {
  /** The logged-in user. Buffers are per user so a shared device never sends
   * one account's events as another's. */
  userId: string | number;
  storage?: Storage;
  send?: SendEvent;
  newId?: () => string;
}

export interface EventQueue {
  /** Buffer an event and try to upload it. Never throws. */
  track(input: ListeningEventInput): Promise<void>;
  /** Upload everything buffered. Safe to call concurrently. Never throws. */
  flush(): Promise<void>;
  pending(): QueuedEvent[];
  /** Flush now and whenever the browser comes back online. Returns a cleanup function. */
  start(): () => void;
}

export const STORAGE_KEY = 'interlude.analytics.pendingEvents';

export function pendingEventsKey(userId: string | number): string {
  return `${STORAGE_KEY}:${userId}`;
}
const activeQueues = new Map<string, Set<() => void>>();

export function clearAnalyticsStorage(
  userId: string | number,
): void {
  const key = pendingEventsKey(userId);
  const queues = activeQueues.get(key);

  for (const discard of [...(queues ?? [])]) {
    discard();
  }

  activeQueues.delete(key);

  try {
    usableLocalStorage()?.removeItem(key);
  } catch {
    // Storage may be unavailable.
  }
}
export const sendEvent: SendEvent = async (event, signal) => {
  await api.post<unknown>('analytics/events/', event, {
    signal,
  });
};

/** localStorage if it is really usable (it can be missing, blocked or a stub). */
export function usableLocalStorage(): Storage | undefined {
  try {
    const candidate = globalThis.localStorage;
    return typeof candidate?.getItem === 'function' && typeof candidate.setItem === 'function'
      ? candidate
      : undefined;
  } catch {
    return undefined; // access blocked (privacy mode)
  }
}

export function createEventQueue(options: EventQueueOptions): EventQueue {
  const storage = options.storage ?? usableLocalStorage();
  const key = pendingEventsKey(options.userId);
  const send = options.send ?? sendEvent;
  const newId = options.newId ?? (() => crypto.randomUUID());
  let memory: QueuedEvent[] = [];
  let inFlight: Promise<void> | null = null;
  let controller = new AbortController();
  let cleanup: (() => void) | null = null;

  function read(): QueuedEvent[] {
    if (!storage) return memory;
    try {
      const parsed: unknown = JSON.parse(storage.getItem(key) ?? '[]');
      return Array.isArray(parsed) ? (parsed as QueuedEvent[]) : [];
    } catch {
      return [];
    }
  }

  function write(events: QueuedEvent[]): void {
    memory = events;
    if (!storage) return;
    try {
      storage.setItem(key, JSON.stringify(events));
    } catch {
      // Quota exceeded or storage disabled: keep the in-memory copy for this session.
    }
  }

  function remove(clientEventId: string): void {
    write(read().filter((e) => e.client_event_id !== clientEventId));
  }

  async function uploadAll(
    signal: AbortSignal,
  ): Promise<void> {
    while (!signal.aborted) {
      const [next] = read();

      if (!next) return;

      try {
        await send(next, signal);
      } catch (error) {
        if (signal.aborted) return;

        // Drop invalid events, but retain temporary failures.
        if (!(error instanceof ApiError && error.status === 400)) {
          return;
        }
      }

      if (signal.aborted) return;

      remove(next.client_event_id);
    }
  }

  const queue: EventQueue = {
    async track(input) {
      if (controller.signal.aborted) return;

      const event: QueuedEvent = {
        ...input,
        client_event_id: newId(),
      };

      write([...read(), event]);

      await queue.flush();
    },

    flush() {
      if (controller.signal.aborted) {
        return Promise.resolve();
      }

      if (!inFlight) {
        const signal = controller.signal;

        inFlight = uploadAll(signal).finally(() => {
          if (controller.signal === signal) {
            inFlight = null;
          }
        });
      }

      return inFlight;
    },

    pending: () => read(),

    start() {
      if (cleanup) return cleanup;

      if (controller.signal.aborted) {
        controller = new AbortController();
      }

      const current = controller;

      const onOnline = () => void queue.flush();

      function stop() {
        if (
          controller !== current ||
          current.signal.aborted
        ) {
          return;
        }

        current.abort();
        inFlight = null;

        window.removeEventListener('online', onOnline);

        const queues = activeQueues.get(key);
        queues?.delete(discard);

        if (queues?.size === 0) {
          activeQueues.delete(key);
        }

        cleanup = null;
      }

      function discard() {
        stop();
        memory = [];

        try {
          storage?.removeItem(key);
        } catch {
          // Storage may be unavailable.
        }
      }

      const queues = activeQueues.get(key) ?? new Set();
      queues.add(discard);
      activeQueues.set(key, queues);

      cleanup = stop;

      window.addEventListener('online', onOnline);
      void queue.flush();

      return stop;
    },
  };
  return queue;
}
