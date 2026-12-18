// Contributor: A (Şevval). The player's queue, opened as a popup above the bar (WBS-8.2).

import { useEffect, useRef, useState } from 'react';

import { Icon } from '../../components/Icon';
import { usePlayer } from './PlayerContext';
import type { PlayerTrack } from './types';

interface QueueEntry {
  track: PlayerTrack;
  index: number;
}

export function PlayerQueue() {
  const player = usePlayer();
  const { queue } = player;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);

  // Close on a click outside the popup or on Escape.
  useEffect(() => {
    if (!open) return;

    function onPointerDown(event: PointerEvent) {
      if (!rootRef.current?.contains(event.target as Node)) {
        setOpen(false);
      }
    }

    function onKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        setOpen(false);
        buttonRef.current?.focus();
      }
    }

    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);

    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const entries: QueueEntry[] = queue.tracks.map((track, index) => ({
    track,
    index,
  }));
  const current = entries[queue.index];
  const upNext = entries.slice(queue.index + 1);
  const earlier = entries.slice(0, Math.max(queue.index, 0));
  const count = queue.tracks.length;

  function row({ track, index }: QueueEntry) {
    const isCurrent = index === queue.index;

    return (
      <li
        key={`${track.id}-${index}`}
        className="player-queue-row"
        aria-current={isCurrent ? 'true' : undefined}
      >
        <span className="player-queue-art" aria-hidden="true">
          <Icon name={isCurrent ? 'volume' : 'music'} />
        </span>

        <span className="player-queue-text">
          <strong>{track.title}</strong>
          <span>{track.artist.username}</span>
        </span>

        {!isCurrent && (
          <button
            type="button"
            className="round-button round-button-sm round-button-remove"
            aria-label={`Remove queue item ${index + 1}`}
            data-tooltip="Remove"
            onClick={() => player.remove(index)}
          >
            <Icon name="trash" />
          </button>
        )}
      </li>
    );
  }

  return (
    <div className="player-queue" ref={rootRef}>
      <button
        ref={buttonRef}
        type="button"
        className="player-icon-button"
        aria-label={`Queue (${count})`}
        aria-expanded={open}
        aria-haspopup="dialog"
        data-tooltip="Queue"
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="queue" />
      </button>

      {open && (
        <div
          className="player-popup player-queue-popup"
          role="dialog"
          aria-label="Queue"
        >
          <header className="player-popup-header">
            <h2>Queue</h2>
            <span>{count} {count === 1 ? 'song' : 'songs'}</span>
            <button
              type="button"
              className="player-icon-button"
              aria-label="Close queue"
              onClick={() => {
                setOpen(false);
                buttonRef.current?.focus();
              }}
            >
              <Icon name="close" />
            </button>
          </header>

          <div className="player-queue-body">
            {current && (
              <section>
                <h3>Now playing</h3>
                <ol>{row(current)}</ol>
              </section>
            )}

            <section>
              <h3>Next up</h3>
              {upNext.length ? (
                <ol>{upNext.map(row)}</ol>
              ) : (
                <p className="player-queue-empty">
                  {player.repeat === 'all' && earlier.length
                    ? 'The queue starts again from the top.'
                    : 'Nothing else queued. Add songs with the queue button.'}
                </p>
              )}
            </section>

            {earlier.length > 0 && (
              <section>
                <h3>Earlier in the queue</h3>
                <ol>{earlier.map(row)}</ol>
              </section>
            )}
          </div>
        </div>
      )}
    </div>
  );
}
