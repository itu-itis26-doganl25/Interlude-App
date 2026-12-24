/** Move by roughly a viewport, landing on a real column (including the last
 * partial page). Two stacked cards in the same column share a snap point. */
export function carouselTarget(
  current: number,
  viewport: number,
  scrollWidth: number,
  columns: readonly number[],
  direction: -1 | 1,
): number {
  const max = Math.max(0, scrollWidth - viewport);
  const bounded = Math.max(0, Math.min(max, current));
  const points = [...new Set([0, max, ...columns.map((left) => Math.max(0, Math.min(max, left)))])];
  const candidates = points.filter((left) => direction > 0 ? left > bounded + 1 : left < bounded - 1);
  const desired = Math.max(0, Math.min(max, bounded + direction * viewport * .8));
  return candidates.reduce((best, left) =>
    Math.abs(left - desired) < Math.abs(best - desired) ? left : best,
    direction > 0 ? max : 0,
  );
}
