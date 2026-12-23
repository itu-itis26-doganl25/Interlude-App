// Contributor: A (Şevval). Where the player bar is, for things that open right above it.

import { useLayoutEffect, useState } from 'react';
import type { CSSProperties } from 'react';

/**
 * The queue popup and the "Added to queue" notice live in document.body, not in the
 * bar: the bar has a backdrop-filter, and an element inside such a parent cannot blur
 * the page behind it. These custom properties place them against the bar instead.
 */
export function usePlayerBarPosition(active: boolean): CSSProperties {
  const [position, setPosition] = useState<CSSProperties>({});

  useLayoutEffect(() => {
    if (!active) return;

    function measure() {
      const bar = document.querySelector('.player-bar');
      if (!bar) return;
      const box = bar.getBoundingClientRect();
      const anchor = bar.classList.contains('player-bar-expanded')
        ? bar.querySelector('.player-extras')?.getBoundingClientRect() ?? box
        : box;
      const width = document.documentElement.clientWidth;
      setPosition({
        '--bar-top': `${Math.max(0, window.innerHeight - anchor.top)}px`,
        '--bar-right': `${Math.max(0, width - box.right)}px`,
        '--bar-center': `${box.left + box.width / 2}px`,
      } as CSSProperties);
    }

    measure();
    window.addEventListener('resize', measure);
    const bar = document.querySelector('.player-bar');
    // The bar appears with the first song and grows when it shows an error.
    const observer = bar && typeof ResizeObserver !== 'undefined'
      ? new ResizeObserver(measure)
      : null;
    if (bar) {
      observer?.observe(bar);
      bar.addEventListener('scroll', measure);
    }

    return () => {
      window.removeEventListener('resize', measure);
      observer?.disconnect();
      bar?.removeEventListener('scroll', measure);
    };
  }, [active]);

  return position;
}
