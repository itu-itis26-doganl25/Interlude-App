// Owner: E (Efe). Selected time range of the analytics pages (FR-38).

import { useSearchParams } from 'react-router-dom';
import { RANGES } from './api';
import type { RangeName } from './api';

const DEFAULT_RANGE: RangeName = '30d';

function isRange(value: string | null): value is RangeName {
  return (RANGES as readonly (string | null)[]).includes(value);
}

/** The range kept in the URL (?range=), so a reload or a shared link keeps it. */
export function useRange(): [RangeName, (range: RangeName) => void] {
  const [params, setParams] = useSearchParams();
  const value = params.get('range');
  return [
    isRange(value) ? value : DEFAULT_RANGE,
    (range) => setParams(range === DEFAULT_RANGE ? {} : { range }, { replace: true }),
  ];
}
