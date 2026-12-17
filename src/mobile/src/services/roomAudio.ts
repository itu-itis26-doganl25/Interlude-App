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
  /** `onState(null)` means the sound was lost; a new state follows when it is back. */
  connect(roomId: string, onState: (state: RoomAudioState | null) => void): void;
  disconnect(): void;
}
