/**
 * Device-side playback recovery (WBS-12.3, FR-53, Project Plan v4).
 *
 * The player state lives on the device only; there is no server-side recovery
 * log. The player saves its state while playing and, after a reconnect or an app
 * start, calls `loadResumePoint()` to offer "Resume <track> at <position>".
 * The queue is stored as song ids; the player turns them back into songs with the
 * catalogue's batch song lookup (WBS-8.1) and drops ids that are no longer playable.
 *
 * Usage in the player (WBS-8.2):
 *   saveResumePoint(session.userId, state);      // on timeupdate, pause, track change, pagehide
 *   const resume = loadResumePoint(session.userId);  // on app start / `online`
 *   clearResumePoint(session.userId);            // when the queue has finished
 *   clearAnalyticsStorage(session.userId);       // on logout, after a final queue.flush()
 */
import { pendingEventsKey, usableLocalStorage } from './eventQueue';

export type RepeatMode = 'off' | 'all' | 'one';

export interface PlayerState {
  song: number;
  position_seconds: number;
  /** Song ids in play order; `queue[queue_index]` is the current song. */
  queue: number[];
  queue_index: number;
  shuffle: boolean;
  repeat: RepeatMode;
  autoplay: boolean;
}

export interface SavedPlayerState extends PlayerState {
  updated_at: string;
}

export const RECOVERY_STORAGE_KEY = 'interlude.analytics.playbackState';

/** Per-user key, so a shared device never offers one account's track to another. */
export function recoveryKey(userId: string | number): string {
  return `${RECOVERY_STORAGE_KEY}:${userId}`;
}

const REPEAT_MODES: readonly RepeatMode[] = ['off', 'all', 'one'];

function isIdList(value: unknown): value is number[] {
  return Array.isArray(value) && value.every((id) => Number.isInteger(id) && id > 0);
}

/** Stored data can be stale or edited by hand; accept only a well-formed state. */
function parseState(raw: string | null): SavedPlayerState | null {
  if (!raw) return null;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const s = value as Record<string, unknown>;
  const valid =
    Number.isInteger(s.song) &&
    typeof s.position_seconds === 'number' &&
    s.position_seconds >= 0 &&
    isIdList(s.queue) &&
    Number.isInteger(s.queue_index) &&
    typeof s.shuffle === 'boolean' &&
    REPEAT_MODES.includes(s.repeat as RepeatMode) &&
    typeof s.autoplay === 'boolean' &&
    typeof s.updated_at === 'string';
  return valid ? (s as unknown as SavedPlayerState) : null;
}

/** Save the current state. Never throws: if storage is unavailable nothing is kept. */
export function saveResumePoint(
  userId: string | number,
  state: PlayerState,
  now: () => Date = () => new Date(),
): void {
  const saved: SavedPlayerState = {
    ...state,
    position_seconds: Math.max(0, Math.floor(state.position_seconds)),
    queue: [...state.queue],
    updated_at: now().toISOString(),
  };
  try {
    usableLocalStorage()?.setItem(recoveryKey(userId), JSON.stringify(saved));
  } catch {
    // storage full or blocked: resuming is a convenience, playback goes on
  }
}

/** Where to resume, or null if there is nothing (valid) to resume. */
export function loadResumePoint(userId: string | number): SavedPlayerState | null {
  try {
    return parseState(usableLocalStorage()?.getItem(recoveryKey(userId)) ?? null);
  } catch {
    return null;
  }
}

export function clearResumePoint(userId: string | number): void {
  try {
    usableLocalStorage()?.removeItem(recoveryKey(userId));
  } catch {
    // storage blocked: nothing persisted to clear
  }
}

/**
 * Remove a user's local analytics data (pending events and resume point).
 * Call on logout, after a final `queue.flush()` while still authenticated.
 */
export function clearAnalyticsStorage(userId: string | number): void {
  const store = usableLocalStorage();
  if (!store) return;
  try {
    store.removeItem(pendingEventsKey(userId));
    store.removeItem(recoveryKey(userId));
  } catch {
    // storage blocked: nothing persisted to clear
  }
}
