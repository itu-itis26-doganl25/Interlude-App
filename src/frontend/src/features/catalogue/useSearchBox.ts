// Owner: A (Şevval). The top-bar search box (WBS-7.2): search as you type.
// Used by layouts/AppLayout.tsx; the results page is SearchPage.tsx.

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { paths } from '../../app/paths';

export const SEARCH_DELAY_MS = 300;

/**
 * - Typing searches once the user pauses; Enter searches straight away.
 * - On the search page the URL is updated in place (no history entry per
 *   word) and a "See all" section (`type`) is kept; the page goes back to 1.
 * - The box shows the URL's query, so reloads, Back/Forward and links keep it
 *   in step; it is emptied when the user leaves the search page.
 */
export function useSearchBox(onSubmitted?: () => void) {
  const location = useLocation();
  const navigate = useNavigate();
  const onSearchPage = location.pathname === paths.search;
  const urlQuery = onSearchPage ? (new URLSearchParams(location.search).get('q') ?? '').trim() : '';

  const [text, setText] = useState(urlQuery);
  // Only the user's own typing starts a search, never a URL change.
  const [typed, setTyped] = useState(false);

  useEffect(() => {
    setText(urlQuery);
    setTyped(false);
  }, [urlQuery, onSearchPage]);

  function search(raw: string, fromSubmit: boolean) {
    const query = raw.trim();
    setTyped(false);
    if (onSearchPage && query === urlQuery) return;
    // Clearing the box elsewhere is not a search; pressing Enter on it still opens the page.
    if (!onSearchPage && !query && !fromSubmit) return;

    const params = new URLSearchParams(onSearchPage ? location.search : '');
    if (query) params.set('q', query); else params.delete('q');
    params.delete('page');
    const queryString = params.toString();
    navigate(
      { pathname: paths.search, search: queryString ? `?${queryString}` : '' },
      { replace: onSearchPage && !fromSubmit },
    );
  }

  useEffect(() => {
    if (!typed) return;
    const timer = setTimeout(() => search(text, false), SEARCH_DELAY_MS);
    return () => clearTimeout(timer);
    // `search` is new on every render; the timer only depends on the typing.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, typed]);

  return {
    text,
    onChange(value: string) {
      setText(value);
      setTyped(true);
    },
    onSubmit(event: FormEvent<HTMLFormElement>) {
      event.preventDefault();
      search(text, true);
      onSubmitted?.();
    },
  };
}
