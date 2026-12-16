/** What the media server says is playing right now. */
export interface RoomAudioState {
  playing: boolean;
  positionMs: number;
  durationMs: number;
  songId: string | null;
}

/** A listen-only connection to a room's audio. */
export interface RoomAudio {
  /** Starts the sound and keeps it up until disconnect; safe to call again. */
  connect(roomId: string, onState: (state: RoomAudioState) => void): void;
  disconnect(): void;
}
