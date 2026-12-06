// Owner: A (Şevval). Display helpers for the catalogue pages (WBS-7.2).

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined) return '–:––';
  const total = Math.max(0, Math.round(seconds));
  return `${Math.floor(total / 60)}:${String(total % 60).padStart(2, '0')}`;
}

export function releaseYear(date: string | null): string | null {
  return date ? date.slice(0, 4) : null;
}
