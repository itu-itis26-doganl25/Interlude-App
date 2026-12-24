import { useCallback, useEffect, useRef, useState } from 'react';
import { listeningService, type HistoryEntry } from '@/services';

/** 'silent' is a background reload: no spinner, and a failure is ignored. */
type LoadMode = 'initial' | 'refresh' | 'silent';

export function useHistory() {
  const [entries, setEntries] = useState<HistoryEntry[] | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loadMoreError, setLoadMoreError] = useState(false);

  const cursorRef = useRef<string | null>(null);
  /** Counts first-page requests; older answers are dropped. */
  const requestRef = useRef(0);
  /** Changes whenever the list restarts, so a late next page is not appended to it. */
  const listRef = useRef(0);
  const loadingMoreRef = useRef(false);

  const loadFirstPage = useCallback(async (mode: LoadMode) => {
    const request = ++requestRef.current;
    if (mode === 'initial') setLoading(true);
    if (mode === 'refresh') setRefreshing(true);
    try {
      const page = await listeningService.getHistory();
      if (request !== requestRef.current) return;
      listRef.current += 1;
      loadingMoreRef.current = false;
      cursorRef.current = page.nextCursor;
      setEntries(page.items);
      setError(null);
      setLoadingMore(false);
      setLoadMoreError(false);
    } catch {
      if (request === requestRef.current && mode !== 'silent') {
        setError('Could not load your history. Please try again.');
      }
    } finally {
      if (mode === 'initial') setLoading(false);
      if (mode === 'refresh') setRefreshing(false);
    }
  }, []);

  const loadMore = useCallback(async () => {
    const cursor = cursorRef.current;
    if (!cursor || loadingMoreRef.current) return;
    const list = listRef.current;
    loadingMoreRef.current = true;
    setLoadingMore(true);
    setLoadMoreError(false);
    try {
      const page = await listeningService.getHistory(cursor);
      if (list !== listRef.current) return;
      cursorRef.current = page.nextCursor;
      setEntries((current) => [...(current ?? []), ...page.items]);
    } catch {
      if (list === listRef.current) setLoadMoreError(true);
    } finally {
      if (list === listRef.current) {
        loadingMoreRef.current = false;
        setLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    loadFirstPage('initial');
  }, [loadFirstPage]);

  const retry = useCallback(() => loadFirstPage('initial'), [loadFirstPage]);
  const refresh = useCallback(() => loadFirstPage('refresh'), [loadFirstPage]);
  const revalidate = useCallback(() => loadFirstPage('silent'), [loadFirstPage]);

  return {
    entries,
    loading,
    refreshing,
    loadingMore,
    error,
    loadMoreError,
    retry,
    refresh,
    loadMore,
    revalidate,
  };
}
