// Contributor: A (Şevval). The player's queue, opened as a popup above the bar (WBS-8.2).

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { Icon } from '../../components/Icon';
import { usePlayer } from './PlayerContext';
import { usePlayerBarPosition } from './usePlayerBarPosition';
import type { PlayerTrack } from './types';

interface QueueEntry {
  track: PlayerTrack;
  index: number;
}

/** The song's cover, or an icon when there is none or it can't be loaded. */
function QueueArt({ cover, current }: { cover?: string | null; current: boolean }) {
  const [failedSrc, setFailedSrc] = useState<string | null>(null);

  return (
    <span className="player-queue-art" aria-hidden="true">
      {cover && cover !== failedSrc
        ? <img src={cover} alt="" loading="lazy" onError={() => setFailedSrc(cover)} />
        : <Icon name={current ? 'volume' : 'music'} />}
    </span>
  );
}

export function PlayerQueue() {
  const player = usePlayer();
  const { queue } = player;
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const popupRef = useRef<HTMLDivElement>(null);
  const position = usePlayerBarPosition(open);

  // Close on a click outside the popup or on Escape.
  useEffect(() => {
    if (!open) return;

    // The popup is at the end of the page (see usePlayerBarPosition), so the keyboard
    // is taken there; closing it goes back to the button.
    popupRef.current?.focus();

    function onPointerDown(event: PointerEvent) {
      const target = event.target as Node;
      if (!rootRef.current?.contains(target) && !popupRef.current?.contains(target)) {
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
  // Played songs stay in the queue (Previous goes back to them) but are not listed or counted.
  const count = queue.tracks.length - Math.max(queue.index, 0);

  function row({ track, index }: QueueEntry) {
    const isCurrent = index === queue.index;

    return (
      <li
        key={`${track.id}-${index}`}
        className="player-queue-row"
        aria-current={isCurrent ? 'true' : undefined}
      >
        <QueueArt cover={track.cover} current={isCurrent} />

        <span className="player-queue-text">
          <strong title={track.title}>{track.title}</strong>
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

      {open && createPortal(
        <div
          ref={popupRef}
          className="player-popup player-queue-popup"
          style={position}
          role="dialog"
          aria-label="Queue"
          tabIndex={-1}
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
                  {player.repeat === 'all' && queue.index > 0
                    ? 'The queue starts again from the top.'
                    : 'Nothing else queued. Add songs with the queue button.'}
                </p>
              )}
            </section>
          </div>
        </div>,
        document.body,
      )}
    </div>
  );
}
