// Owner: A (Şevval). Data loading for the catalogue pages (WBS-7.2).

import { useEffect, useState } from 'react';
import { ApiError } from '../../lib/api/client';

export type Loadable<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string; notFound: boolean }
  /** `refreshing`: a newer request is on its way; `data` is the previous answer. */
  | { status: 'ready'; data: T; refreshing: boolean };

/**
 * Runs `load` whenever `key` changes and ignores answers that arrive after a
 * newer request started (fast typing, quick paging).
 *
 * While a new request runs, the previous results stay on screen (marked
 * `refreshing`) instead of flashing a loading message on every keystroke.
 */
export function useLoad<T>(load: () => Promise<T>, key: string): [Loadable<T>, () => void] {
  const [state, setState] = useState<Loadable<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setState((current) => (current.status === 'ready'
      ? { ...current, refreshing: true }
      : { status: 'loading' }));
    load()
      .then((data) => { if (active) setState({ status: 'ready', data, refreshing: false }); })
      .catch((err: unknown) => {
        if (!active) return;
        setState({
          status: 'error',
          notFound: err instanceof ApiError && err.status === 404,
          message: err instanceof Error ? err.message : 'Something went wrong.',
        });
      });
    return () => { active = false; };
    // `load` is recreated every render; `key` says when it really changed.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  return [state, () => setAttempt((n) => n + 1)];
}
