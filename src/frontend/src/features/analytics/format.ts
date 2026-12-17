// Owner: E (Efe). Display helpers for the analytics pages (WBS-13.1, WBS-12.2).

export function formatCount(value: number): string {
  return value.toLocaleString('en-US');
}

/** "Dec 16" for an ISO date, whatever the browser's time zone. */
export function formatDay(isoDate: string): string {
  return new Date(`${isoDate}T00:00:00Z`).toLocaleDateString('en-US', {
    month: 'short', day: 'numeric', timeZone: 'UTC',
  });
}

/** Whole-number axis ticks from 0 to at least `max`, in steps of 1, 2 or 5 x 10^n. */
export function axisTicks(max: number): number[] {
  const rough = Math.max(1, max / 4);
  const power = 10 ** Math.floor(Math.log10(rough));
  const step = [1, 2, 5, 10].map((n) => n * power).find((n) => n >= rough) ?? 10 * power;
  const intervals = Math.max(1, Math.ceil(max / step));
  return Array.from({ length: intervals + 1 }, (_, i) => i * step);
}

/** "0 min", "42 min" or "1,204 h 5 min"; anything played at all is at least 1 min. */
export function formatListeningTime(seconds: number): string {
  if (seconds <= 0) return '0 min';
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  return `${formatCount(Math.floor(minutes / 60))} h ${minutes % 60} min`;
}
