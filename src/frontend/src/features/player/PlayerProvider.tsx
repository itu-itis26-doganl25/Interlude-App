// Owner: B (Lara Doğan). Music player implementation (WBS-8.2).

import {
  useEffect,
  useRef,
  useState,
} from 'react';

import type { ReactNode } from 'react';

import { PlayerContext } from './PlayerContext';
import { PlaybackMediaSession } from './PlaybackMediaSession';
import { QueueNotice } from './QueueNotice';
import { tabAudioOutput } from '../../lib/audio/tabAudioOutput';
import type { AudioOutput } from '../../lib/audio/tabAudioOutput';

import {
  saveResumePoint,
  clearResumePoint,
} from '../../lib/analytics/playbackRecovery';
import type { RepeatMode } from '../../lib/analytics/playbackRecovery';
import type {
  EventQueue,
  ListeningEventType,
} from '../../lib/analytics/eventQueue';

import {
  appendTracks,
  createQueue,
  currentTrack,
  moveQueue,
  pickRefill,
  removeTrack,
  shuffleQueue,
  startFromCurrent,
  unshuffleQueue,
} from './queue';

import type {
  PlaybackQueue,
  PlaybackStatus,
  PlayerTrack,
  StreamResolver,
} from './types';

function recordEvent(
  analytics: EventQueue | undefined,
  track: PlayerTrack,
  eventType: ListeningEventType,
  position: number,
) {
  if (!analytics) return;

  const safePosition = Number.isFinite(position)
    ? Math.max(0, Math.floor(position))
    : 0;

  void analytics.track({
    song: track.id,
    event_type: eventType,
    position_seconds: Math.min(
      safePosition,
      track.duration_seconds ?? safePosition,
    ),
  }).catch(() => {
    // Analytics failures must not interrupt playback.
  });
}

/** What shuffle needs to know, readable from the audio listeners too. */
interface ShuffleState {
  on: boolean;
  /** The queue's order before shuffling, to go back to when shuffle is turned off. */
  original: readonly PlayerTrack[];
  /** The list being played (a playlist, an album...): shuffle adds its songs. */
  source: readonly PlayerTrack[];
  /** Songs shuffle added by itself. */
  refills: WeakSet<PlayerTrack>;
}

/** Step to the next song; with shuffle on, one more song joins the end of the queue. */
function goToNext(
  queue: PlaybackQueue,
  wrap: boolean,
  shuffle: ShuffleState,
): PlaybackQueue {
  const moved = moveQueue(queue, 1, wrap);
  if (!shuffle.on || moved.index !== queue.index + 1) return moved;

  const added = pickRefill(moved, shuffle.source);
  if (!added) return moved;
  shuffle.refills.add(added);
  return { ...moved, tracks: [...moved.tracks, added] };
}

interface PlayerProviderProps {
  children: ReactNode;
  resolveStream: StreamResolver;
  analytics?: EventQueue;
  userId?: string;
}

export function PlayerProvider({
  children,
  resolveStream,
  analytics,
  userId,
}: PlayerProviderProps) {
  const [queue, setQueue] = useState<PlaybackQueue>(
    () => createQueue([]),
  );

  const [revision, setRevision] = useState(0);
  const [status, setStatus] =
    useState<PlaybackStatus>('idle');

  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(0);
  const [volume, setVolumeState] = useState(0.8);
  const [muted, setMuted] = useState(false);
  const [error, setError] = useState('');
  const [repeat, setRepeatState] = useState<RepeatMode>('off');
  const [shuffle, setShuffleState] = useState(false);
  const shuffleRef = useRef<ShuffleState>({
    on: false,
    original: [],
    source: [],
    refills: new WeakSet(),
  });
  // Counts "add to queue" presses: each one shows the notice again.
  const [queuedCount, setQueuedCount] = useState(0);

  const audioRef = useRef<HTMLAudioElement | null>(null);
  const outputRef = useRef<AudioOutput | null>(null);
  const volumeRef = useRef(0.8);
  const lastAudibleVolumeRef = useRef(0.8);
  const mutedRef = useRef(false);
  // Read when a song ends, inside the audio listeners.
  const repeatRef = useRef<RepeatMode>('off');
  const queueLengthRef = useRef(0);

  const recoveryRef = useRef<{
    track: PlayerTrack;
    position: number;
    attempted: boolean;
    shouldPlay: boolean;
    started: boolean;
    completed: boolean;
  } | null>(null);

  const track = currentTrack(queue);

  useEffect(() => {
    queueLengthRef.current = queue.tracks.length;
  }, [queue]);

  useEffect(() => {
    if (!analytics) return;

    return analytics.start();
  }, [analytics]);

  useEffect(() => {
    if (!track) {
      recoveryRef.current = null;
      setStatus('idle');
      setPosition(0);
      setDuration(0);
      setError('');
      return;
    }

    const controller = new AbortController();

    let active = true;
    let recovering = false;

    if (recoveryRef.current?.track !== track) {
      recoveryRef.current = {
        track,
        position: 0,
        attempted: false,
        shouldPlay: true,
        started: false,
        completed: false,
      };
    }

    const recovery = recoveryRef.current;
    let audio: HTMLAudioElement | null = null;
    let output: AudioOutput | null = null;

    setStatus('loading');
    setPosition(recovery.position);
    setDuration(track.duration_seconds ?? 0);
    setError('');

    function onPlaying() {
      if (!active || recovering) return;

      output?.setActive(true);
      setStatus('playing');

      if (!recovery.started) {
        recovery.started = true;

        recordEvent(
          analytics,
          recovery.track,
          'play',
          audio?.currentTime ?? recovery.position,
        );
      }
    }

    function onPause() {
      if (!active) return;

      output?.setActive(false);
      setStatus((current) =>
        current === 'error' || current === 'ended'
          ? current
          : 'paused',
      );
    }

    function onTimeUpdate() {
      if (active && audio) {
        recovery.position = audio.currentTime;
        setPosition(audio.currentTime);
      }
    }

    function onMetadata() {
      if (active && audio && Number.isFinite(audio.duration)) {
        setDuration(audio.duration);
      }
    }

    function onEnded() {
      if (!active) return;

      if (recovery.started && !recovery.completed) {
        recovery.completed = true;

        recordEvent(
          analytics,
          recovery.track,
          'complete',
          audio?.currentTime ?? recovery.position,
        );
      }

      const mode = repeatRef.current;

      // Repeat one, or repeat all with a one-song queue: play it again.
      if (
        audio &&
        (mode === 'one' ||
          (mode === 'all' && queueLengthRef.current === 1))
      ) {
        recovery.position = 0;
        recovery.started = false;
        recovery.completed = false;
        audio.currentTime = 0;
        setPosition(0);
        output?.setActive(true);
        void audio.play().catch(() => onError());
        return;
      }

      output?.setActive(false);
      setStatus('ended');
      setQueue((current) => goToNext(current, mode === 'all', shuffleRef.current));
    }

    function onError() {
      if (!active || recovering) return;

      output?.setActive(false);
      setStatus('error');
      setError('Unable to play this track. Please try again.');
    }

    function onMediaError() {
      if (!active || recovering) return;

      const code = audio?.error?.code;

      // An aborted or undecodable stream is not an expiry failure.
      if (code === 1 || code === 3 || recovery.attempted) {
        onError();
        return;
      }

      recovering = true;
      recovery.attempted = true;

      setStatus('loading');
      setRevision((current) => current + 1);
    }

    async function loadTrack() {
      try {
        const url = await resolveStream(
          track!.id,
          controller.signal,
        );

        if (!active) return;

        if (!url.trim()) {
          throw new Error('Missing stream URL.');
        }

        audio = new Audio();
        audioRef.current = audio;
        // Keep the actual media element in the document for desktop Safari's
        // media session discovery. It has no native controls and no layout.
        if (audio instanceof HTMLAudioElement) {
          audio.hidden = true;
          audio.setAttribute('aria-hidden', 'true');
          document.body.appendChild(audio);
        }

        audio.preload = 'metadata';
        audio.volume = volumeRef.current;
        output = tabAudioOutput.register(audio, mutedRef.current);
        outputRef.current = output;

        audio.addEventListener('playing', onPlaying);
        audio.addEventListener('pause', onPause);
        audio.addEventListener('timeupdate', onTimeUpdate);
        audio.addEventListener('loadedmetadata', onMetadata);
        audio.addEventListener('durationchange', onMetadata);
        audio.addEventListener('ended', onEnded);
        audio.addEventListener('error', onMediaError);

        audio.src = url;

        if (recovery.position > 0) {
          audio.currentTime = recovery.position;
        }

        if (!recovery.shouldPlay) {
          setStatus('paused');
          return;
        }

        try {
          output.setActive(true);
          await audio.play();
        } catch (err: unknown) {
          if (!active || recovering) return;
          output.setActive(false);

          if (
            err instanceof DOMException &&
            err.name === 'NotAllowedError'
          ) {
            setStatus('paused');
            setError('Press play to start listening.');
          } else {
            onError();
          }
        }
      } catch (err: unknown) {
        if (!active) return;
        output?.setActive(false);

        setStatus('error');
        setError(
          err instanceof Error
            ? err.message
            : 'Unable to load the stream.',
        );
      }
    }

    void loadTrack();

    return () => {
      active = false;
      controller.abort();

      if (!audio) return;

      audio.removeEventListener('playing', onPlaying);
      audio.removeEventListener('pause', onPause);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('loadedmetadata', onMetadata);
      audio.removeEventListener('durationchange', onMetadata);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onMediaError);

      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      if (audio instanceof HTMLAudioElement) audio.remove();
      output?.dispose();
      if (outputRef.current === output) outputRef.current = null;

      if (audioRef.current === audio) {
        audioRef.current = null;
      }
    };
  }, [track, revision, resolveStream, analytics]);

  const savedPosition = Math.floor(position);

  useEffect(() => {
    if (!userId || !track) return;

    const recovery = recoveryRef.current;

    if (
      !recovery ||
      recovery.track !== track ||
      !recovery.started
    ) {
      return;
    }

    if (
      status === 'ended' &&
      recovery.completed &&
      queue.index === queue.tracks.length - 1 &&
      repeat === 'off'
    ) {
      clearResumePoint(userId);
      return;
    }

    if (
      status === 'idle' ||
      status === 'loading' ||
      recovery.completed
    ) {
      return;
    }

    saveResumePoint(userId, {
      song: track.id,
      position_seconds: savedPosition,
      queue: queue.tracks.map((item) => item.id),
      queue_index: queue.index,
      shuffle,
      repeat,
      autoplay: false,
    });
  }, [userId, track, queue, status, savedPosition, repeat, shuffle]);

  function skipCurrent() {
    const recovery = recoveryRef.current;

    if (!recovery || !recovery.started || recovery.completed) {
      return;
    }

    recovery.completed = true;

    recordEvent(
      analytics,
      recovery.track,
      'skip',
      audioRef.current?.currentTime ?? recovery.position,
    );
  }

  function playTracks(
    tracks: readonly PlayerTrack[],
    startIndex = 0,
    startPosition = 0,
  ) {
    skipCurrent();

    let nextQueue = createQueue(tracks, startIndex);
    if (shuffle) nextQueue = startFromCurrent(nextQueue);
    shuffleRef.current.source = nextQueue.tracks;
    shuffleRef.current.original = nextQueue.tracks;
    if (shuffle) nextQueue = shuffleQueue(nextQueue);
    const nextTrack = currentTrack(nextQueue);

    if (nextTrack) {
      const safePosition = Number.isFinite(startPosition)
        ? Math.max(0, startPosition)
        : 0;

      recoveryRef.current = {
        track: nextTrack,
        position: Math.min(
          safePosition,
          nextTrack.duration_seconds ?? safePosition,
        ),
        attempted: false,
        shouldPlay: true,
        started: false,
        completed: false,
      };
    } else {
      recoveryRef.current = null;
    }

    setQueue(nextQueue);
    setRevision((current) => current + 1);
  }

  function enqueue(tracks: readonly PlayerTrack[]) {
    if (tracks.length === 0) return;
    setQueue((current) => appendTracks(current, tracks));
    setQueuedCount((count) => count + 1);
  }

  function remove(index: number) {
    // A song you took out of "Next up" is not brought back by shuffle.
    const removed = queue.tracks[index];
    if (removed && index > queue.index) {
      shuffleRef.current.source = shuffleRef.current.source
        .filter((item) => item.id !== removed.id);
    }
    setQueue((current) => removeTrack(current, index));
  }

  function retry() {
    if (track) {
      const recovery = recoveryRef.current;

      if (recovery?.track === track) {
        recovery.attempted = false;
        recovery.shouldPlay = true;
      }

      setRevision((current) => current + 1);
    }
  }

  function play() {
    const audio = audioRef.current;

    if (!track) return;

    if (recoveryRef.current) {
      recoveryRef.current.shouldPlay = true;
    }

    if (!audio || status === 'error') {
      retry();
      return;
    }

    setError('');

    if (audio.ended || status === 'ended') {
      audio.currentTime = 0;
      setPosition(0);

      if (recoveryRef.current) {
        recoveryRef.current.position = 0;
        recoveryRef.current.attempted = false;
        recoveryRef.current.started = false;
        recoveryRef.current.completed = false;
      }
    }

    outputRef.current?.setActive(true);
    void audio.play().catch(() => {
      if (audioRef.current !== audio) return;
      outputRef.current?.setActive(false);

      setStatus('error');
      setError('Unable to start playback. Please try again.');
    });
  }

  function pause() {
    if (recoveryRef.current) {
      recoveryRef.current.shouldPlay = false;
    }

    audioRef.current?.pause();
    outputRef.current?.setActive(false);
  }

  function next() {
    const updated = goToNext(queue, repeat === 'all', shuffleRef.current);

    if (updated !== queue) {
      skipCurrent();
      setQueue(updated);
    }
  }

  function previous() {
    const updated = moveQueue(queue, -1, repeat === 'all');

    if (updated !== queue) {
      skipCurrent();
      setQueue(updated);
    }
  }

  function seek(seconds: number) {
    const audio = audioRef.current;

    if (!audio || !Number.isFinite(seconds)) return;
    if (!Number.isFinite(audio.duration)) return;

    const target = Math.max(
      0,
      Math.min(seconds, audio.duration),
    );

    audio.currentTime = target;

    if (recoveryRef.current) {
      recoveryRef.current.position = target;
    }

    setPosition(target);
  }

  function setVolume(value: number) {
    if (!Number.isFinite(value)) return;

    const nextVolume = Math.min(1, Math.max(0, value));

    volumeRef.current = nextVolume;
    setVolumeState(nextVolume);
    if (nextVolume > 0) lastAudibleVolumeRef.current = nextVolume;
    const nextMuted = nextVolume === 0;
    mutedRef.current = nextMuted;
    setMuted(nextMuted);
    // Moving the slider after mute must restore sound, not just move the thumb.
    if (audioRef.current) audioRef.current.volume = nextVolume;
    outputRef.current?.setMuted(nextMuted);
  }

  function setRepeat(mode: RepeatMode) {
    repeatRef.current = mode;
    setRepeatState(mode);
  }

  function setShuffle(on: boolean) {
    const state = shuffleRef.current;
    setShuffleState(on);
    state.on = on;
    if (on) {
      state.original = queue.tracks;
      setQueue(shuffleQueue(queue));
    } else {
      setQueue(unshuffleQueue(queue, state.original, state.refills));
    }
  }

  function toggleMute() {
    const nextMuted = !mutedRef.current;
    if (!nextMuted && volumeRef.current === 0) {
      setVolume(lastAudibleVolumeRef.current);
      return;
    }
    mutedRef.current = nextMuted;
    setMuted(nextMuted);

    outputRef.current?.setMuted(nextMuted);
  }

  return (
    <PlayerContext.Provider
      value={{
        userId,
        queue,
        track,
        status,
        position,
        duration,
        volume,
        muted,
        error,
        repeat,
        shuffle,
        playTracks,
        enqueue,
        remove,
        play,
        pause,
        next,
        previous,
        seek,
        setVolume,
        toggleMute,
        setRepeat,
        setShuffle,
        retry,
      }}
    >
      <PlaybackMediaSession />
      {children}
      <QueueNotice count={queuedCount} />
    </PlayerContext.Provider>
  );
}
