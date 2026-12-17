import React, {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { AppState } from 'react-native';
import { useAuth } from '@/providers/AuthProvider';
import {
  connectivityService,
  keyValueStorage,
  listeningService,
  musicService,
  recommendationService,
  type ConnectivityService,
  type KeyValueStorage,
} from '@/services';
import { createMockPlayerService, type PlayerService } from '@/services/playerService';
import type { Song } from '@/types/models';
import {
  PLAYER_STORAGE_KEY,
  parseSnapshot,
  rebuildPlayer,
  type PlayerSnapshot,
} from '@/utils/player-snapshot';

export type RepeatMode = 'off' | 'all' | 'one';

export interface QueueItem {
  song: Song;
  /** 'user' songs come from a list the user played; 'recommended' ones are added by autoplay. */
  source: 'user' | 'recommended';
}

interface PlayerState {
  queue: QueueItem[];
  /** -1 while nothing is loaded. */
  currentIndex: number;
  isPlaying: boolean;
  positionMs: number;
  shuffle: boolean;
  repeat: RepeatMode;
  autoplay: boolean;
  /** Why the current song is not playing; null when all is well. */
  error: string | null;
}

interface PlayerActions {
  play(song: Song, context?: Song[]): void;
  toggle(): void;
  next(): void;
  previous(): void;
  seek(positionMs: number): void;
  toggleShuffle(): void;
  cycleRepeat(): void;
  setAutoplay(value: boolean): void;
  playQueueItem(index: number): void;
  clear(): void;
}

export type PlayerContextValue = PlayerState & { currentSong: Song | null } & PlayerActions;

/** Ask the backend for more songs when fewer than this many are left after the current one. */
const PREFETCH_THRESHOLD = 2;
const RECOMMEND_LIMIT = 10;
/** "Previous" restarts the song instead of going back when more than this has been played. */
const RESTART_THRESHOLD_MS = 3000;
/** How many coming songs the audio engine is asked to buffer. */
const AUDIO_PREFETCH_COUNT = 5;
/** While playing, the position is saved at most this often. */
const PROGRESS_SAVE_INTERVAL_MS = 5000;
/** "true" or "false". Belongs to the device, so signing out keeps it. */
const AUTOPLAY_STORAGE_KEY = 'interlude.autoplay';

const INITIAL_STATE: PlayerState = {
  queue: [],
  currentIndex: -1,
  isPlaying: false,
  positionMs: 0,
  shuffle: false,
  repeat: 'off',
  autoplay: true,
  error: null,
};

const REPEAT_ORDER: RepeatMode[] = ['off', 'all', 'one'];

function currentOf(state: PlayerState): Song | null {
  return state.currentIndex >= 0 ? (state.queue[state.currentIndex]?.song ?? null) : null;
}

function upcomingCount(state: PlayerState): number {
  return state.currentIndex < 0 ? 0 : state.queue.length - state.currentIndex - 1;
}

function nextIndexOf(state: PlayerState): number | null {
  if (state.currentIndex + 1 < state.queue.length) return state.currentIndex + 1;
  if (state.repeat === 'all' && state.queue.length > 0) return 0;
  return null;
}

function upcomingSongs(state: PlayerState): Song[] {
  if (state.currentIndex < 0) return [];
  const after = state.queue.slice(state.currentIndex + 1);
  const wrapped = state.repeat === 'all' ? state.queue.slice(0, state.currentIndex) : [];
  return [...after, ...wrapped].slice(0, AUDIO_PREFETCH_COUNT).map((item) => item.song);
}

function shuffled<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

/** Keeps the played part and the current song; shuffles only user songs after it. */
function shuffleUpcoming(queue: QueueItem[], currentIndex: number): QueueItem[] {
  const head = queue.slice(0, currentIndex + 1);
  const upcoming = queue.slice(currentIndex + 1);
  return [
    ...head,
    ...shuffled(upcoming.filter((item) => item.source === 'user')),
    ...upcoming.filter((item) => item.source === 'recommended'),
  ];
}

const PlayerContext = createContext<PlayerContextValue | null>(null);

export function PlayerProvider({
  children,
  service,
  storage = keyValueStorage,
  connectivity = connectivityService,
}: {
  children: ReactNode;
  service?: PlayerService;
  storage?: KeyValueStorage;
  connectivity?: ConnectivityService;
}) {
  const { status, user } = useAuth();
  const userId = status === 'authenticated' ? (user?.id ?? null) : null;
  const [fallbackService] = useState(() => createMockPlayerService());
  const engine = service ?? fallbackService;

  const [state, setState] = useState<PlayerState>(INITIAL_STATE);
  // Mirror of `state` that is always current, so engine callbacks never see stale values.
  const stateRef = useRef<PlayerState>(state);
  // The queue in its natural (unshuffled) order, used to undo shuffle.
  const originalRef = useRef<QueueItem[]>([]);
  const listenRef = useRef<{ songId: string; startedAt: string } | null>(null);
  const fetchEpochRef = useRef(0);
  const inFlightRef = useRef(false);
  /** Whose player is being saved; null while signed out. */
  const userIdRef = useRef<string | null>(null);
  /** Grows whenever a pending restore must be thrown away. */
  const restoreTokenRef = useRef(0);
  const retryRestoreRef = useRef(false);
  const lastSavedAtRef = useRef(0);
  /** The stored or newly made choice; null while the user has never made one. */
  const autoplayChoiceRef = useRef<boolean | null>(null);
  const autoplayLoadRef = useRef<Promise<void> | null>(null);
  const writingRef = useRef<Promise<void>>(Promise.resolve());

  const controller = useMemo(() => {
    const update = (patch: Partial<PlayerState>) => {
      stateRef.current = { ...stateRef.current, ...patch };
      setState(stateRef.current);
    };

    // ----- saving -----

    /** Writes run one after another; a failing store must never interrupt playback. */
    const write = (operation: () => Promise<void>) => {
      writingRef.current = writingRef.current.then(operation).catch(() => {});
    };

    const forget = () => write(() => storage.removeItem(PLAYER_STORAGE_KEY));

    /** Does nothing while the player is empty, so the last saved player is kept. */
    const save = () => {
      const owner = userIdRef.current;
      const current = stateRef.current;
      const song = currentOf(current);
      if (!owner || !song) return;
      const open = listenRef.current;
      const snapshot: PlayerSnapshot = {
        version: 1,
        userId: owner,
        items: current.queue.map((item) => ({ songId: item.song.id, source: item.source })),
        originalOrder: originalRef.current.map((item) => item.song.id),
        currentSongId: song.id,
        positionMs: current.positionMs,
        shuffle: current.shuffle,
        repeat: current.repeat,
        autoplay: current.autoplay,
        openListen: open ? { startedAt: open.startedAt } : null,
      };
      const raw = JSON.stringify(snapshot);
      lastSavedAtRef.current = Date.now();
      write(() => storage.setItem(PLAYER_STORAGE_KEY, raw));
    };

    // ----- listening events -----

    const openListen = (song: Song) => {
      const startedAt = new Date().toISOString();
      listenRef.current = { songId: song.id, startedAt };
      try {
        void Promise.resolve(
          listeningService.reportStart({ songId: song.id, roomId: null, startedAt }),
        ).catch(() => {});
      } catch {
        // Reporting must never interrupt playback.
      }
    };

    /** Closes the open listen. `skipped: false` means the song played to its end. */
    const finishListen = (skipped: boolean) => {
      const open = listenRef.current;
      if (!open) return;
      listenRef.current = null;
      const current = stateRef.current;
      const song = currentOf(current);
      const durationListenedMs = !skipped && song ? song.durationMs : current.positionMs;
      try {
        void Promise.resolve(
          listeningService.report({
            songId: open.songId,
            roomId: null,
            startedAt: open.startedAt,
            durationListenedMs,
            skipped,
          }),
        ).catch(() => {});
      } catch {
        // Reporting must never interrupt playback.
      }
    };

    // ----- recommendations (autoplay) -----

    const appendRecommended = (songs: Song[]) => {
      const current = stateRef.current;
      const known = new Set(current.queue.map((item) => item.song.id));
      const fresh: QueueItem[] = [];
      for (const song of songs) {
        if (known.has(song.id)) continue;
        known.add(song.id);
        fresh.push({ song, source: 'recommended' });
      }
      if (fresh.length === 0) return;
      originalRef.current = [...originalRef.current, ...fresh];
      update({ queue: [...current.queue, ...fresh] });
      save();
    };

    const maybePrefetch = () => {
      const current = stateRef.current;
      const song = currentOf(current);
      if (!song || !current.autoplay || current.repeat !== 'off') return;
      if (upcomingCount(current) >= PREFETCH_THRESHOLD) return;
      if (inFlightRef.current) return;

      inFlightRef.current = true;
      const epoch = fetchEpochRef.current;
      let request: Promise<Song[]>;
      try {
        request = Promise.resolve(
          recommendationService.getUpNext({
            seedSongId: song.id,
            excludeSongIds: current.queue.map((item) => item.song.id),
            limit: RECOMMEND_LIMIT,
          }),
        );
      } catch (error) {
        request = Promise.reject(error);
      }
      request
        .then((songs) => {
          // A newer play()/clear() made this answer stale.
          if (epoch !== fetchEpochRef.current) return;
          if (Array.isArray(songs)) appendRecommended(songs);
        })
        .catch(() => {
          // Ignored on purpose; the next trigger (next song, play, autoplay on) retries.
        })
        .finally(() => {
          if (epoch === fetchEpochRef.current) inFlightRef.current = false;
        });
    };

    // ----- playback -----

    const startAt = (queue: QueueItem[], index: number) => {
      const song = queue[index].song;
      update({ queue, currentIndex: index, isPlaying: true, positionMs: 0, error: null });
      engine.load(song);
      engine.play();
      openListen(song);
      save();
      maybePrefetch();
    };

    /** The user did something newer than whatever was being restored. */
    const cancelRestore = () => {
      restoreTokenRef.current += 1;
      retryRestoreRef.current = false;
    };

    const play = (song: Song, context?: Song[]) => {
      cancelRestore();
      finishListen(true);
      fetchEpochRef.current += 1;
      inFlightRef.current = false;

      const list = context && context.length > 0 ? context : [song];
      const base = list.some((item) => item.id === song.id) ? list : [song, ...list];
      const items: QueueItem[] = base.map((item) => ({ song: item, source: 'user' }));
      const index = base.findIndex((item) => item.id === song.id);
      originalRef.current = items;
      const queue = stateRef.current.shuffle ? shuffleUpcoming(items, index) : items;
      startAt(queue, index);
    };

    const toggle = () => {
      const current = stateRef.current;
      const song = currentOf(current);
      if (!song) return;
      if (current.isPlaying) {
        engine.pause();
        update({ isPlaying: false });
        save();
        return;
      }
      if (current.error) {
        engine.load(song);
        engine.seek(current.positionMs);
      }
      engine.play();
      update({ isPlaying: true, error: null });
      if (!listenRef.current) openListen(song);
      save();
    };

    const seek = (positionMs: number) => {
      const song = currentOf(stateRef.current);
      if (!song) return;
      const clamped = Math.min(Math.max(positionMs, 0), song.durationMs);
      engine.seek(clamped);
      update({ positionMs: clamped });
      save();
    };

    const next = () => {
      const current = stateRef.current;
      if (!currentOf(current)) return;
      const target = nextIndexOf(current);
      if (target === null) return;
      finishListen(true);
      startAt(current.queue, target);
    };

    const previous = () => {
      const current = stateRef.current;
      if (!currentOf(current)) return;
      if (current.positionMs > RESTART_THRESHOLD_MS || current.currentIndex <= 0) {
        engine.seek(0);
        update({ positionMs: 0 });
        save();
        return;
      }
      finishListen(true);
      startAt(current.queue, current.currentIndex - 1);
    };

    const playQueueItem = (index: number) => {
      const current = stateRef.current;
      if (index < 0 || index >= current.queue.length) return;
      finishListen(true);
      startAt(current.queue, index);
    };

    const toggleShuffle = () => {
      const current = stateRef.current;
      if (!current.shuffle) {
        originalRef.current = [...current.queue];
        update({ shuffle: true, queue: shuffleUpcoming(current.queue, current.currentIndex) });
        save();
        return;
      }
      const order = new Map(originalRef.current.map((item, i) => [item, i]));
      const restored = [...current.queue].sort(
        (a, b) =>
          (order.get(a) ?? Number.MAX_SAFE_INTEGER) - (order.get(b) ?? Number.MAX_SAFE_INTEGER),
      );
      const currentItem = current.queue[current.currentIndex];
      update({
        shuffle: false,
        queue: restored,
        currentIndex: currentItem ? restored.indexOf(currentItem) : -1,
      });
      save();
    };

    const cycleRepeat = () => {
      const current = stateRef.current;
      const nextMode = REPEAT_ORDER[(REPEAT_ORDER.indexOf(current.repeat) + 1) % REPEAT_ORDER.length];
      update({ repeat: nextMode });
      save();
      if (nextMode === 'off') maybePrefetch();
    };

    /** Reads the stored choice once; later calls wait for that same read. */
    const loadAutoplayChoice = () => {
      autoplayLoadRef.current ??= storage
        .getItem(AUTOPLAY_STORAGE_KEY)
        .catch(() => null)
        .then((raw) => {
          // A choice made while this was loading wins.
          if (autoplayChoiceRef.current !== null) return;
          if (raw !== 'true' && raw !== 'false') return;
          autoplayChoiceRef.current = raw === 'true';
          update({ autoplay: autoplayChoiceRef.current });
        });
      return autoplayLoadRef.current;
    };

    const setAutoplay = (value: boolean) => {
      autoplayChoiceRef.current = value;
      write(() => storage.setItem(AUTOPLAY_STORAGE_KEY, String(value)));
      update({ autoplay: value });
      save();
      if (value) maybePrefetch();
    };

    const clear = () => {
      cancelRestore();
      finishListen(true);
      // Entering a room empties the player; what was playing stays on the device.
      save();
      fetchEpochRef.current += 1;
      inFlightRef.current = false;
      engine.pause();
      engine.stop();
      originalRef.current = [];
      update({ queue: [], currentIndex: -1, isPlaying: false, positionMs: 0, error: null });
    };

    // ----- engine events -----

    const handleProgress = (positionMs: number) => {
      if (!currentOf(stateRef.current)) return;
      update({ positionMs });
      if (
        stateRef.current.isPlaying &&
        Date.now() - lastSavedAtRef.current >= PROGRESS_SAVE_INTERVAL_MS
      ) {
        save();
      }
    };

    const handleError = (message: string) => {
      if (!currentOf(stateRef.current)) return;
      update({ isPlaying: false, error: message });
      save();
    };

    const handlePlayingChange = (playing: boolean) => {
      const song = currentOf(stateRef.current);
      if (!song || playing === stateRef.current.isPlaying) return;
      update({ isPlaying: playing });
      if (playing && !listenRef.current) openListen(song);
      save();
    };

    const handleEnded = () => {
      const current = stateRef.current;
      const song = currentOf(current);
      if (!song) return;
      finishListen(false);

      if (current.repeat === 'one') {
        update({ positionMs: 0, isPlaying: true });
        engine.load(song);
        engine.play();
        openListen(song);
        save();
        return;
      }

      const target = nextIndexOf(current);
      if (target !== null) {
        startAt(current.queue, target);
        return;
      }

      // End of the queue: rewind and wait for the user.
      engine.load(song);
      update({ isPlaying: false, positionMs: 0 });
      save();
    };

    // ----- recovery -----

    /** Brings the saved player back, paused. */
    const restore = async () => {
      const owner = userIdRef.current;
      if (!owner || currentOf(stateRef.current)) return;
      cancelRestore();
      const token = restoreTokenRef.current;
      const isStale = () => token !== restoreTokenRef.current;

      await writingRef.current;
      await loadAutoplayChoice();
      const raw = await storage.getItem(PLAYER_STORAGE_KEY).catch(() => null);
      if (isStale()) return;
      const snapshot = parseSnapshot(raw);
      if (!snapshot) return;
      if (snapshot.userId !== owner) {
        forget();
        return;
      }

      let songs: Song[];
      try {
        songs = await musicService.getSongs(snapshot.items.map((item) => item.songId));
      } catch {
        // Most likely offline: keep the record and try again once the connection is back.
        if (!isStale()) retryRestoreRef.current = true;
        return;
      }
      if (isStale()) return;
      const player = rebuildPlayer(snapshot, songs);
      if (!player) {
        forget();
        return;
      }

      originalRef.current = player.original;
      // The unfinished listen goes on; it is reported when it ends, not now.
      listenRef.current = player.openListen;
      update({
        queue: player.queue,
        currentIndex: player.currentIndex,
        isPlaying: false,
        positionMs: player.positionMs,
        shuffle: snapshot.shuffle,
        repeat: snapshot.repeat,
        autoplay: autoplayChoiceRef.current ?? snapshot.autoplay,
      });
      engine.load(player.queue[player.currentIndex].song);
      engine.seek(player.positionMs);
      save();
      maybePrefetch();
    };

    const signIn = (id: string) => {
      userIdRef.current = id;
      void restore();
    };

    /** `deleteRecord` is true for a real sign-out, false when the app starts signed out. */
    const signOut = (deleteRecord: boolean) => {
      userIdRef.current = null;
      clear();
      if (deleteRecord) forget();
    };

    const handleConnectivity = (isOnline: boolean) => {
      if (isOnline) {
        if (retryRestoreRef.current) void restore();
        return;
      }
      if (!stateRef.current.isPlaying) return;
      // Pause in place; the user decides when to go on.
      engine.pause();
      update({ isPlaying: false });
      save();
    };

    return {
      play,
      toggle,
      next,
      previous,
      seek,
      toggleShuffle,
      cycleRepeat,
      setAutoplay,
      playQueueItem,
      clear,
      handleProgress,
      handleEnded,
      handleError,
      handlePlayingChange,
      handleConnectivity,
      signIn,
      signOut,
      save,
      loadAutoplayChoice,
    };
  }, [engine, storage]);

  useEffect(() => {
    void controller.loadAutoplayChoice();
  }, [controller]);

  useEffect(() => {
    const offProgress = engine.onProgress(controller.handleProgress);
    const offEnded = engine.onEnded(controller.handleEnded);
    const offError = engine.onError(controller.handleError);
    const offPlaying = engine.onPlayingChange(controller.handlePlayingChange);
    return () => {
      offProgress();
      offEnded();
      offError();
      offPlaying();
    };
  }, [engine, controller]);

  useEffect(() => () => engine.pause(), [engine]);

  const wasSignedInRef = useRef(false);
  useEffect(() => {
    if (userId) {
      wasSignedInRef.current = true;
      controller.signIn(userId);
    } else if (status === 'unauthenticated') {
      controller.signOut(wasSignedInRef.current);
      wasSignedInRef.current = false;
    }
  }, [status, userId, controller]);

  useEffect(
    () => connectivity.subscribe(controller.handleConnectivity),
    [connectivity, controller],
  );

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'background') controller.save();
    });
    return () => subscription.remove();
  }, [controller]);

  // A string, so the engine hears about the list only when it really changes.
  const upcomingKey = upcomingSongs(state)
    .map((song) => song.id)
    .join('|');
  useEffect(() => {
    engine.prefetch(upcomingSongs(stateRef.current));
  }, [engine, upcomingKey]);

  const value = useMemo<PlayerContextValue>(
    () => ({
      ...state,
      currentSong: state.currentIndex >= 0 ? (state.queue[state.currentIndex]?.song ?? null) : null,
      play: controller.play,
      toggle: controller.toggle,
      next: controller.next,
      previous: controller.previous,
      seek: controller.seek,
      toggleShuffle: controller.toggleShuffle,
      cycleRepeat: controller.cycleRepeat,
      setAutoplay: controller.setAutoplay,
      playQueueItem: controller.playQueueItem,
      clear: controller.clear,
    }),
    [state, controller],
  );

  return <PlayerContext.Provider value={value}>{children}</PlayerContext.Provider>;
}

export function usePlayer(): PlayerContextValue {
  const context = useContext(PlayerContext);
  if (!context) throw new Error('usePlayer must be used within a PlayerProvider');
  return context;
}
