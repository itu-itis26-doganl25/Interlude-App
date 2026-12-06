// Owner: A (Şevval). Data loading for the catalogue pages (WBS-7.2).

import { useEffect, useState } from 'react';
import { ApiError } from '../../lib/api/client';

export type Loadable<T> =
  | { status: 'loading' }
  | { status: 'error'; message: string; notFound: boolean }
  | { status: 'ready'; data: T };

/**
 * Runs `load` whenever `key` changes and ignores answers that arrive after a
 * newer request started (fast typing, quick paging).
 */
export function useLoad<T>(load: () => Promise<T>, key: string): [Loadable<T>, () => void] {
  const [state, setState] = useState<Loadable<T>>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    setState({ status: 'loading' });
    load()
      .then((data) => { if (active) setState({ status: 'ready', data }); })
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
