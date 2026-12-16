import { describe, expect, it } from 'vitest';
import { axisTicks, formatDay } from '../../src/features/analytics/format';

describe('axisTicks', () => {
  it.each([
    [0, [0, 1]],
    [1, [0, 1]],
    [3, [0, 1, 2, 3]],
    [10, [0, 5, 10]],
    [1273, [0, 500, 1000, 1500]],
  ])('covers %i with round whole numbers', (max, ticks) => {
    expect(axisTicks(max)).toEqual(ticks);
  });
});

describe('formatDay', () => {
  it('keeps the calendar day in every time zone', () => {
    expect(formatDay('2026-12-01')).toBe('Dec 1');
  });
});
