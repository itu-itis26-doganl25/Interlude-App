// Endless scrolling for a paged list: page 1 comes from the caller (useLoad), and
// later pages are fetched here and appended as the reader nears the end.

import { useCallback, useRef, useState } from 'react';
import type { Page } from './api';

interface More<T> {
  /** The first page these extra pages follow; a new first page starts over. */
  first: Page<T> | null;
  items: T[];
  lastPage: number;
  hasNext: boolean;
  loading: boolean;
  error: boolean;
}

export function useMorePages<T extends { id: number }>(
  first: Page<T> | null,
  fetchPage: (page: number) => Promise<Page<T>>,
) {
  const empty = (page: Page<T> | null): More<T> => ({
    first: page, items: [], lastPage: 1, hasNext: !!page?.next, loading: false, error: false,
  });
  const [more, setMore] = useState<More<T>>(() => empty(first));
  // A new first page (other filters, a refresh) drops what was appended to the old one.
  const current = more.first === first ? more : empty(first);
  // The first page whose next page is being fetched. Kept per list: a request for an old
  // list (filters changed mid-load) must not block loading the new one.
  const busyFor = useRef<Page<T> | null>(null);

  const loadMore = useCallback(() => {
    if (!first || busyFor.current === first || !current.hasNext) return;
    busyFor.current = first;
    const page = current.lastPage + 1;
    setMore({ ...current, loading: true, error: false });
    fetchPage(page)
      .then((result) => {
        setMore((latest) => {
          // An answer for a list that has since been replaced is dropped.
          if (latest.first !== first) return latest;
          const base = latest;
          const seen = new Set([...first.results, ...base.items].map((item) => item.id));
          return {
            ...base,
            items: [...base.items, ...result.results.filter((item) => !seen.has(item.id))],
            lastPage: page,
            hasNext: !!result.next,
            loading: false,
          };
        });
      })
      .catch(() => setMore((latest) => (latest.first === first ? { ...latest, loading: false, error: true } : latest)))
      .finally(() => { if (busyFor.current === first) busyFor.current = null; });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [first, current.hasNext, current.lastPage, fetchPage]);

  return {
    items: first ? [...first.results, ...current.items] : [],
    hasNext: current.hasNext,
    loading: current.loading,
    error: current.error,
    loadMore,
  };
}
