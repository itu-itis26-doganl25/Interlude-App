// Owner: B (Lara Doğan). Music player UI (WBS-8.2).

export interface PlayerTrack {
  id: number;
  title: string;
  artist: {
    id: number;
    username: string;
  };
  duration_seconds: number | null;
  cover?: string | null;
  /** Present when the track came from a catalogue song. */
  is_liked?: boolean;
}

export type PlaybackStatus =
  | 'idle'
  | 'loading'
  | 'playing'
  | 'paused'
  | 'ended'
  | 'error';

export interface PlaybackQueue {
  tracks: PlayerTrack[];
  index: number;
}

export type StreamResolver = (
  songId: number,
  signal: AbortSignal,
) => Promise<string>;
