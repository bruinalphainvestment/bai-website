'use client';

import { useEffect, useRef, useState } from 'react';

import { queryToHash } from '../_lib/address';
import { replaceAddress, useSearchText } from '../_lib/search-text';

const QUERY_DELAY_MS = 200;

/** What is typed, written to the URL after a pause. */
export function useQuery(): [string, (query: string) => void] {
  const urlQuery = useSearchText();
  const [state, setState] = useState({
    query: urlQuery,
    written: urlQuery,
    seen: urlQuery,
  });
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  // The URL changed and it wasn't this box: Back, or a link to this page.
  if (urlQuery !== state.seen) {
    const isOurs = urlQuery === state.written || state.query !== state.written;
    setState({
      ...state,
      seen: urlQuery,
      ...(isOurs ? {} : { query: urlQuery, written: urlQuery }),
    });
  }

  useEffect(() => () => clearTimeout(timer.current), []);

  const setQuery = (query: string) => {
    setState((current) => ({ ...current, query }));
    clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const written = query.trim();
      setState((current) => ({ ...current, written }));
      replaceAddress(`/review${window.location.search}${queryToHash(query)}`);
    }, QUERY_DELAY_MS);
  };
  return [state.query, setQuery];
}
