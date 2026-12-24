import { describe, expect, it } from 'vitest';
import { carouselTarget } from '../../src/features/discovery/carouselScroll';

describe('carousel scrolling', () => {
  const columns = Array.from({ length: 20 }, (_, index) => index * 168);

  it('lands on a real column rather than leaving a partial card at the start', () => {
    expect(carouselTarget(0, 500, 3348, columns, 1)).toBe(336);
    expect(carouselTarget(336, 500, 3348, columns, -1)).toBe(0);
  });

  it('advances past the current column and can reach the last partial page', () => {
    expect(carouselTarget(0, 160, 3348, columns, 1)).toBe(168);
    const max = 3348 - 500;
    expect(carouselTarget(2688, 500, 3348, columns, 1)).toBe(max);
    expect(carouselTarget(max, 500, 3348, columns, 1)).toBe(max);
    expect(carouselTarget(0, 500, 3348, columns, -1)).toBe(0);
  });

  it('handles stacked cards, resized viewports, and lists without overflow', () => {
    expect(carouselTarget(0, 500, 1100, [0, 0, 168, 168, 336, 336, 504], 1)).toBe(336);
    expect(carouselTarget(1000, 1000, 700, [], 1)).toBe(0);
    expect(carouselTarget(-10, 500, 100, [], -1)).toBe(0);
  });
});
