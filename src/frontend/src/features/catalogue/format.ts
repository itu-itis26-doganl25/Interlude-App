// Owner: A (Şevval). Display helpers for the catalogue pages (WBS-7.2).

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '–:––';
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function releaseYear(date: string | null): string | null {
  return date ? date.slice(0, 4) : null;
}

/** "42 min" or "1 h 5 min"; null when no song has a known length. */
export function totalLength(seconds: (number | null)[]): string | null {
  const known = seconds.filter((s): s is number => s !== null);
  if (known.length === 0) return null;
  const minutes = Math.max(1, Math.round(known.reduce((a, b) => a + b, 0) / 60));
  return minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`;
}
