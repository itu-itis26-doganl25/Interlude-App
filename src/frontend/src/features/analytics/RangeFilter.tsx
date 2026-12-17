// Owner: E (Efe). Time range selector of the analytics pages (FR-38).

import { RANGES } from './api';
import type { RangeName } from './api';

export function RangeFilter({ value, onChange }: {
  value: RangeName;
  onChange: (range: RangeName) => void;
}) {
  return (
    <div className="range-filter" role="group" aria-label="Time range">
      {RANGES.map((range) => (
        <button
          key={range}
          type="button"
          aria-pressed={range === value}
          aria-label={`Last ${parseInt(range, 10)} days`}
          onClick={() => onChange(range)}
        >
          {range.toUpperCase()}
        </button>
      ))}
    </div>
  );
}
