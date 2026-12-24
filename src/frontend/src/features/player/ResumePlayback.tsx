// Owner: B (Lara Doğan). Resume playback UI (WBS-8.2 / WBS-12.3).

import { useEffect, useRef, useState } from 'react';

import {
  clearResumePoint,
  loadResumePoint,
} from '../../lib/analytics/playbackRecovery';

import { usePlayer } from './PlayerContext';
import { restoreQueue } from './restoreQueue';

export function ResumePlayback({ userId }: { userId: string }) {
  const player = usePlayer();

  const [saved, setSaved] = useState(
    () => loadResumePoint(userId),
  );

  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const requestRef = useRef<AbortController | null>(null);

  useEffect(() => {
    return () => requestRef.current?.abort();
  }, []);

  if (!saved) return null;

  async function resume() {
    if (!saved || requestRef.current) return;

    const controller = new AbortController();
    requestRef.current = controller;

    setBusy(true);
    setError('');

    try {
      const restored = await restoreQueue(
        saved,
        undefined,
        controller.signal,
      );

      if (controller.signal.aborted) return;

      if (!restored) {
        setError('No songs from the saved queue are available.');
        return;
      }

      player.setRepeat(saved.repeat);
      player.playTracks(
        restored.tracks,
        restored.index,
        restored.position,
      );
    } catch {
      if (!controller.signal.aborted) {
        setError('Unable to restore playback. Please try again.');
      }
    } finally {
      if (requestRef.current === controller) {
        requestRef.current = null;
      }

      if (!controller.signal.aborted) setBusy(false);
    }
  }

  function dismiss() {
    requestRef.current?.abort();
    clearResumePoint(userId);
    setSaved(null);
  }

  const seconds = Number.isFinite(saved.position_seconds)
    ? Math.max(0, Math.floor(saved.position_seconds))
    : 0;

  const position = `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;

  return (
    <div className="player-resume">
      <strong>Continue listening</strong>
      <span>Resume your previous session at {position}.</span>

      <div className="player-resume-actions">
        <button
          type="button"
          className="player-control-button player-play-button"
          disabled={busy}
          onClick={() => void resume()}
        >
          {busy ? 'Restoring...' : 'Resume playback'}
        </button>

        <button
          type="button"
          className="player-control-button"
          onClick={dismiss}
        >
          Dismiss
        </button>
      </div>

      {error && <span role="alert">{error}</span>}
    </div>
  );
}
