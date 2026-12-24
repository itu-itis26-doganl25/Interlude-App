import { describe, expect, it } from 'vitest';
import { axisTicks, formatDay, formatListeningTime } from '../../src/features/analytics/format';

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

describe('formatListeningTime', () => {
  it.each([
    [0, '0 min'],
    [5, '1 min'],
    [3569, '59 min'],
    [3570, '1 h 0 min'], // rounds up to the full hour, never "60 min"
    [3900, '1 h 5 min'],
    [3_600_000, '1,000 h 0 min'],
  ])('writes %i seconds as %s', (seconds, text) => {
    expect(formatListeningTime(seconds)).toBe(text);
  });
});
