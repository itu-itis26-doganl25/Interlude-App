import type { ListeningReport } from './listeningService';
import type { KeyValueStorage } from './storageService';

const STORAGE_KEY = 'interlude.listeningOutbox';
/** Whose reports are waiting; the server takes the user from the token that sends them. */
const OWNER_KEY = 'interlude.listeningOutbox.owner';
const MAX_EVENTS = 500;

/** The server will never accept this event; sending it again is pointless. */
export class ListeningRejectedError extends Error {}

/** Keeps listening reports on the device until the server has taken them. */
export interface ListeningOutbox {
  /** Never rejects; resolves after an attempt to send. */
  report(event: ListeningReport): Promise<void>;
  /** Sends what is waiting, oldest first, one at a time. */
  flush(): Promise<void>;
  /** Called after signing in. Reports left by a different user are deleted, not sent. */
  start(userId?: string): Promise<void>;
  /** Called on sign-out: deletes what is waiting and ignores reports until start(). */
  reset(): Promise<void>;
}

/** UUID v4 shape. It only has to be unique enough for the server to spot a repeat. */
const createEventId = () =>
  'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (char) => {
    const random = Math.floor(Math.random() * 16);
    return (char === 'x' ? random : (random % 4) + 8).toString(16);
  });

function parseEvents(raw: string | null): ListeningReport[] {
  try {
    const value: unknown = JSON.parse(raw ?? '[]');
    if (!Array.isArray(value)) return [];
    return value.filter(
      (item): item is ListeningReport => typeof item?.songId === 'string',
    );
  } catch {
    return [];
  }
}

export function createListeningOutbox({
  send,
  storage,
}: {
  send: (event: ListeningReport) => Promise<void>;
  storage: KeyValueStorage;
}): ListeningOutbox {
  // The queue lives in memory, so a failing device store does not stop sending.
  let queue: ListeningReport[] = [];
  let enabled = true;
  /** Grows on every reset, so that older async work can tell it is outdated. */
  let generation = 0;
  let loading: Promise<void> | null = null;
  let writing: Promise<void> = Promise.resolve();
  let flushing: Promise<void> | null = null;

  const load = () => {
    if (!loading) {
      const startedIn = generation;
      loading = (async () => {
        const raw = await storage.getItem(STORAGE_KEY).catch(() => null);
        if (startedIn === generation) queue = parseEvents(raw);
      })();
    }
    return loading;
  };

  /** Writes run one after another, so an older queue never overwrites a newer one. */
  const write = (operation: () => Promise<void>) => {
    writing = writing.then(operation).catch(() => {});
    return writing;
  };

  const persist = () =>
    write(() =>
      queue.length > 0
        ? storage.setItem(STORAGE_KEY, JSON.stringify(queue))
        : storage.removeItem(STORAGE_KEY),
    );

  /** Anything that waits for load() from now on also waits for this check. */
  const claim = (userId: string) => {
    const loaded = load();
    const startedIn = generation;
    loading = loaded.then(async () => {
      await writing;
      const owner = await storage.getItem(OWNER_KEY).catch(() => null);
      if (startedIn !== generation) return;
      if (owner !== null && owner !== userId) {
        queue = [];
        await persist();
      }
      await write(() => storage.setItem(OWNER_KEY, userId));
    });
  };

  const drain = async () => {
    try {
      await load();
      while (enabled && queue.length > 0) {
        const head = queue[0];
        const startedIn = generation;
        let failed = false;
        try {
          await send(head);
        } catch (error) {
          failed = !(error instanceof ListeningRejectedError);
        }
        // Signed out while sending: the old event is already gone.
        if (startedIn !== generation) continue;
        if (failed) return;
        queue = queue.filter((event) => event !== head);
        await persist();
      }
    } finally {
      // Cleared in the same step as leaving the loop, so no new event is missed.
      flushing = null;
    }
  };

  const flush = () => {
    if (!flushing) flushing = drain();
    return flushing;
  };

  return {
    async report(event) {
      if (!enabled) return;
      const startedIn = generation;
      await load();
      if (startedIn !== generation) return;
      queue = [...queue, { ...event, eventId: createEventId() }].slice(-MAX_EVENTS);
      await persist();
      await flush();
    },

    flush,

    start(userId) {
      enabled = true;
      // Must come before flush(), so nothing is sent before the owner is checked.
      if (userId) claim(userId);
      return flush();
    },

    reset() {
      enabled = false;
      generation += 1;
      queue = [];
      // Nothing from the store may be read back after this.
      loading = Promise.resolve();
      persist();
      return write(() => storage.removeItem(OWNER_KEY));
    },
  };
}
