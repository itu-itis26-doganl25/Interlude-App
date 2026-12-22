// Contributor: A (Şevval). "Added to queue", shown for a moment above the player bar.

import { useEffect, useState } from 'react';
import { createPortal } from 'react-dom';

import { Icon } from '../../components/Icon';
import { usePlayerBarPosition } from './usePlayerBarPosition';
import './player.css';

const SHOWN_MS = 2000;
/** The same as the fade in player.css. */
const FADE_MS = 300;

/** `count` goes up on every press: the one notice stays and its time starts over. */
export function QueueNotice({ count }: { count: number }) {
  const [phase, setPhase] = useState<'hidden' | 'shown' | 'leaving'>('hidden');
  const position = usePlayerBarPosition(phase !== 'hidden');

  useEffect(() => {
    if (count === 0) return;
    setPhase('shown');
    const leave = setTimeout(() => setPhase('leaving'), SHOWN_MS);
    const hide = setTimeout(() => setPhase('hidden'), SHOWN_MS + FADE_MS);
    return () => {
      clearTimeout(leave);
      clearTimeout(hide);
    };
  }, [count]);

  if (phase === 'hidden') return null;

  return createPortal(
    <div
      className={`player-queue-notice${phase === 'leaving' ? ' player-queue-notice-leaving' : ''}`}
      style={position}
      role="status"
    >
      <Icon name="queue" aria-hidden="true" />
      {/* A new key per press, so screen readers announce it again. */}
      <span key={count}>Added to queue</span>
    </div>,
    document.body,
  );
}
