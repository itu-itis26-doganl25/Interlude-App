/** The audio engine on a device (expo-audio). */
import {
  clearPreloadedSource,
  createAudioPlayer,
  preload,
  requestNotificationPermissionsAsync,
  setAudioModeAsync,
  type AudioPlayer,
  type AudioStatus,
} from 'expo-audio';
import type { Song } from '@/types/models';
import type { StreamUrls } from './api/streamUrls';
import type { PlayerService } from './playerService';

const UPDATE_INTERVAL_MS = 500;
/** How many coming songs are downloaded; Android keeps each whole file in memory. */
const PRELOAD_COUNT = 2;

const NOT_PLAYABLE = 'Could not play this song.';

function messageFor(error: unknown): string {
  const status = (error as { status?: number | null } | null)?.status;
  if (status === 404) return 'This song is not available.';
  if (status === null) return 'Could not load the song. Check your connection.';
  return NOT_PLAYABLE;
}

function listeners<T extends unknown[]>() {
  const set = new Set<(...args: T) => void>();
  return {
    add(callback: (...args: T) => void) {
      set.add(callback);
      return () => {
        set.delete(callback);
      };
    },
    emit: (...args: T) => set.forEach((callback) => callback(...args)),
  };
}

export function createExpoPlayerService(
  urls: StreamUrls,
  /** Off where the background playback service does not exist (Expo Go). */
  { lockScreen = true }: { lockScreen?: boolean } = {},
): PlayerService {
  const progress = listeners<[number]>();
  const ended = listeners<[]>();
  const failed = listeners<[string]>();
  const playingChanged = listeners<[boolean]>();

  let player: AudioPlayer | null = null;
  let song: Song | null = null;
  /** Grows with every new source, so that late answers are dropped. */
  let request = 0;
  /** The native player holds the current song. */
  let sourceSet = false;
  let loaded = false;
  /** Whether the app (or the lock screen) wants sound. */
  let wanted = false;
  /** Whether sound was coming out at the last update. */
  let audible = false;
  /** Set by our own pause until the player confirms it. */
  let pausing = false;
  let positionMs = 0;
  let pendingSeekMs: number | null = null;
  let retried = false;
  let finished = false;

  /** Downloaded or downloading audio: song id to the address it was asked with. */
  const preloaded = new Map<string, string>();
  /** Grows with every new list of coming songs, so that older work stops. */
  let preloadRound = 0;

  const drop = (uri: string) => {
    clearPreloadedSource({ uri }).catch(() => {});
  };

  const release = (songId: string) => {
    const uri = preloaded.get(songId);
    if (uri === undefined) return;
    preloaded.delete(songId);
    drop(uri);
  };

  const download = async (songId: string, round: number) => {
    const uri = await urls.get(songId);
    if (round !== preloadRound || preloaded.get(songId) === uri) return;
    release(songId);
    preloaded.set(songId, uri);
    try {
      await preload({ uri });
    } catch {
      // It loads when it is played; the next list tries again.
      if (preloaded.get(songId) === uri) preloaded.delete(songId);
      return;
    }
    // Released while downloading: the bytes arrived after the clear.
    if (preloaded.get(songId) !== uri) drop(uri);
  };

  const preloadAudio = async (songIds: string[]) => {
    const round = ++preloadRound;
    await urls.prefetch(songIds);
    if (round !== preloadRound) return;
    const next = songIds.slice(0, PRELOAD_COUNT);
    // The current song stays: the player may only now be reading it.
    const keep = new Set([...next, ...(song ? [song.id] : [])]);
    [...preloaded.keys()].filter((id) => !keep.has(id)).forEach(release);
    await Promise.all(next.map((id) => download(id, round).catch(() => {})));
  };

  const seekNative = (ms: number) => {
    player?.seekTo(ms / 1000).catch(() => {});
  };

  const halt = () => {
    wanted = false;
    audible = false;
    pausing = false;
    player?.pause();
  };

  const fail = (message: string) => {
    request += 1;
    sourceSet = false;
    loaded = false;
    halt();
    failed.emit(message);
  };

  const fetchSource = (options?: { fresh?: boolean }) => {
    const current = song;
    if (!current) return;
    const id = ++request;
    sourceSet = false;
    loaded = false;
    audible = false;
    urls.get(current.id, options).then(
      (uri) => {
        if (id !== request || !player) return;
        player.replace({ uri });
        sourceSet = true;
        if (lockScreen) {
          player.setActiveForLockScreen(
            true,
            {
              title: current.title,
              artist: current.artistName,
              ...(current.coverUrl && { artworkUrl: current.coverUrl }),
            },
            { showSeekBackward: true, showSeekForward: true },
          );
        }
        // With a position to go back to, playing waits until the song is loaded.
        if (wanted && pendingSeekMs === null) player.play();
      },
      (error) => {
        if (id === request) fail(messageFor(error));
      },
    );
  };

  const recover = () => {
    if (retried) {
      fail(NOT_PLAYABLE);
      return;
    }
    retried = true;
    pendingSeekMs ??= positionMs > 0 ? positionMs : null;
    fetchSource({ fresh: true });
  };

  const handleStatus = (status: AudioStatus) => {
    if (!sourceSet || !song) return;
    if (status.error) {
      recover();
      return;
    }
    if (!status.isLoaded) return;
    if (!loaded) {
      loaded = true;
      if (pendingSeekMs !== null) {
        seekNative(pendingSeekMs);
        pendingSeekMs = null;
        if (wanted) player?.play();
        return;
      }
    }
    if (finished) return;
    if (status.didJustFinish) {
      finished = true;
      wanted = false;
      audible = false;
      ended.emit();
      return;
    }

    if (status.playing) {
      if (pausing) return;
      retried = false;
      audible = true;
      positionMs = Math.round(status.currentTime * 1000);
      if (song.durationMs > 0) positionMs = Math.min(positionMs, song.durationMs);
      if (!wanted) {
        // Resumed from the lock screen or a headset.
        wanted = true;
        playingChanged.emit(true);
      }
      progress.emit(positionMs);
      return;
    }

    pausing = false;
    if (status.isBuffering) return;
    if (wanted && audible) {
      // Paused from outside: lock screen, unplugged headphones, another app.
      wanted = false;
      playingChanged.emit(false);
    }
    audible = false;
  };

  const ensurePlayer = () => {
    if (player) return;
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
      interruptionMode: 'doNotMix',
    }).catch(() => {});
    // Android shows the lock screen controls as a notification.
    requestNotificationPermissionsAsync()?.catch(() => {});
    player = createAudioPlayer(null, { updateInterval: UPDATE_INTERVAL_MS });
    player.addListener('playbackStatusUpdate', handleStatus);
  };

  return {
    load(next) {
      ensurePlayer();
      halt();
      song = next;
      positionMs = 0;
      pendingSeekMs = null;
      retried = false;
      finished = false;
      fetchSource();
    },

    play() {
      if (!song) return;
      wanted = true;
      pausing = false;
      finished = false;
      if (!sourceSet) return;
      if (!urls.isFresh(song.id)) {
        pendingSeekMs ??= positionMs > 0 ? positionMs : null;
        fetchSource();
        return;
      }
      if (pendingSeekMs === null) player?.play();
    },

    pause() {
      pausing = audible;
      wanted = false;
      audible = false;
      player?.pause();
    },

    seek(ms) {
      positionMs = ms;
      finished = false;
      if (loaded) seekNative(ms);
      else pendingSeekMs = ms;
    },

    stop() {
      request += 1;
      preloadRound += 1;
      [...preloaded.keys()].forEach(release);
      song = null;
      sourceSet = false;
      loaded = false;
      halt();
      player?.clearLockScreenControls();
    },

    prefetch(songs) {
      void preloadAudio(songs.map((item) => item.id)).catch(() => {});
    },

    onProgress: progress.add,
    onEnded: ended.add,
    onError: failed.add,
    onPlayingChange: playingChanged.add,
  };
}
