// WBS-4.4: a paginated list of people, shared by the followers, following and friends pages.

import { useEffect, useState } from 'react';
import type { ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { paths } from '../../app/paths';
import { ApiError } from '../../lib/api/client';
import type { PersonCard } from './api';
import type { PeoplePage } from './followApi';
import { PersonRow } from './PersonRow';
import './follow.css';

type State =
  | { status: 'loading' }
  | { status: 'ready'; people: PersonCard[]; page: number; hasMore: boolean }
  | { status: 'not-found' }
  | { status: 'error' };

type Props = {
  title: string;
  /** Must keep the same identity between renders (useCallback), or the list reloads. */
  load: (page: number) => Promise<PeoplePage>;
  emptyText: string;
  backTo?: string;
  action?: (person: PersonCard) => ReactNode;
};

export function PeopleList({ title, load, emptyText, backTo, action }: Props) {
  const [state, setState] = useState<State>({ status: 'loading' });
  const [attempt, setAttempt] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [moreFailed, setMoreFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setState({ status: 'loading' });
    load(1)
      .then((result) => {
        if (!cancelled) {
          setState({ status: 'ready', people: result.results, page: 1, hasMore: Boolean(result.next) });
        }
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        setState({ status: error instanceof ApiError && error.status === 404 ? 'not-found' : 'error' });
      });
    return () => {
      cancelled = true;
    };
  }, [load, attempt]);

  async function loadMore(page: number) {
    setLoadingMore(true);
    setMoreFailed(false);
    try {
      const result = await load(page);
      setState((current) => current.status === 'ready'
        ? { status: 'ready', people: [...current.people, ...result.results], page, hasMore: Boolean(result.next) }
        : current);
    } catch {
      setMoreFailed(true);
    } finally {
      setLoadingMore(false);
    }
  }

  if (state.status === 'not-found') {
    return (
      <section className="page-container">
        <h1 className="page-heading">Profile not found</h1>
        <p className="page-lede">This account does not exist or is no longer active.</p>
        <Link className="text-link" to={paths.home}>Back to home</Link>
      </section>
    );
  }

  return (
    <section className="page-container" aria-labelledby="people-title">
      {backTo && <p className="people-back"><Link className="text-link" to={backTo}>Back to profile</Link></p>}
      <h1 id="people-title" className="people-title">{title}</h1>

      {state.status === 'loading' && <p className="profile-empty" role="status">Loading…</p>}

      {state.status === 'error' && (
        <>
          <p className="profile-empty" role="alert">The list could not be loaded.</p>
          <button type="button" className="button button-ghost people-more"
            onClick={() => setAttempt((n) => n + 1)}>Try again</button>
        </>
      )}

      {state.status === 'ready' && (state.people.length === 0
        ? <p className="profile-empty">{emptyText}</p>
        : (
          <>
            <ul className="person-list">
              {state.people.map((person) => (
                <PersonRow key={person.id} person={person} action={action?.(person)} />
              ))}
            </ul>
            {moreFailed && <p className="profile-empty" role="alert">More people could not be loaded.</p>}
            {state.hasMore && (
              <button type="button" className="button button-ghost people-more" disabled={loadingMore}
                onClick={() => loadMore(state.page + 1)}>Load more</button>
            )}
          </>
        ))}
    </section>
  );
}
