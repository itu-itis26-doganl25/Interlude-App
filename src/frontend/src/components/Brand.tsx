// Owner: B (Lara Doğan). Shared branding component (WBS-1.5).
// Glass UI: the wordmark in the site font with a CD behind its last letters. The disc takes
// the theme's colours and rolls in when the page loads. Hover spins it up and it coasts to a
// stop when you leave; a click gives it a quick scratch backwards. Still otherwise, so it
// costs nothing while you are not touching it.

import { useEffect, useRef } from 'react';
import { Link } from 'react-router-dom';
import { paths } from '../app/paths';

const TOP_SPEED = 1;      // turns per second while hovered
const RAMP = 0.12;        // how quickly it speeds up and slows down (0–1 per frame)

export function Brand() {
  const disc = useRef<HTMLSpanElement>(null);
  const spin = useRef<Animation | null>(null);
  const target = useRef(0);
  const frame = useRef(0);
  const hovered = useRef(false);

  useEffect(() => () => {
    cancelAnimationFrame(frame.current);
    spin.current?.cancel();
  }, []);

  /** Eases the spin's playback rate towards `target`; pauses once it has stopped. */
  function steer(rate: number) {
    const node = disc.current;
    if (!node || !node.animate || window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (!spin.current) {
      spin.current = node.animate(
        [{ transform: 'rotate(0turn)' }, { transform: 'rotate(1turn)' }],
        { duration: 1000 / TOP_SPEED, iterations: Infinity },
      );
      spin.current.playbackRate = 0;
    }
    target.current = rate;
    cancelAnimationFrame(frame.current);
    const step = () => {
      const animation = spin.current;
      if (!animation) return;
      const next = animation.playbackRate + (target.current - animation.playbackRate) * RAMP;
      const settled = Math.abs(next - target.current) < 0.01;
      animation.playbackRate = settled ? target.current : next;
      if (animation.playState !== 'running') animation.play();
      if (settled && target.current === 0) animation.pause();
      else frame.current = requestAnimationFrame(step);
    };
    frame.current = requestAnimationFrame(step);
  }

  function scratch() {
    steer(-3);
    window.setTimeout(() => steer(hovered.current ? TOP_SPEED : 0), 260);
  }

  return (
    <Link
      className="brand"
      to={paths.home}
      aria-label="Interlude home"
      onPointerEnter={() => { hovered.current = true; steer(TOP_SPEED); }}
      onPointerLeave={() => { hovered.current = false; steer(0); }}
      onFocus={() => { hovered.current = true; steer(TOP_SPEED); }}
      onBlur={() => { hovered.current = false; steer(0); }}
      onPointerDown={scratch}
    >
      <span className="brand-cd-slot" aria-hidden="true">
        <span className="brand-cd" ref={disc} />
      </span>
      <span className="brand-word">Interlude<span className="brand-dot">.</span></span>
    </Link>
  );
}
