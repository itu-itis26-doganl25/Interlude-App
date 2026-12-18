// Owner: E (Efe). Plays-over-time line chart (FR-37), drawn as SVG without a chart library.

import { useId, useState } from 'react';
import type { KeyboardEvent, PointerEvent } from 'react';
import type { PlaysPoint } from './api';
import { axisTicks, formatCount, formatDay } from './format';

const plural = (plays: number) => `${formatCount(plays)} ${plays === 1 ? 'play' : 'plays'}`;

/**
 * The line is drawn in a 100 x 100 box stretched over the plot; dots and labels are
 * HTML placed in percent, so nothing has to be measured and text is never stretched.
 */
export function PlaysChart({ points }: { points: PlaysPoint[] }) {
  const [active, setActive] = useState<number | null>(null);
  // useId adds punctuation that a url(#…) reference may not accept.
  const areaFill = `plays-area-${useId().replace(/[^a-zA-Z0-9_-]/g, '')}`;
  if (points.length === 0) return null;

  const last = points.length - 1;
  const ticks = axisTicks(Math.max(...points.map((point) => point.plays)));
  const top = ticks[ticks.length - 1];
  const x = (index: number) => (last === 0 ? 50 : (100 * index) / last);
  const y = (plays: number) => 100 - (100 * plays) / top;

  const line = points.map((point, i) => `${i === 0 ? 'M' : 'L'}${x(i)},${y(point.plays)}`).join(' ');
  const labelled = [...new Set([0, Math.floor(last / 2), last])];
  // A range switch can leave an index past the end of a shorter series.
  const index = active === null ? null : Math.min(active, last);
  const point = index === null ? null : points[index];
  const spoken = points[index ?? last];

  function onPointer(event: PointerEvent<HTMLDivElement>) {
    const box = event.currentTarget.getBoundingClientRect();
    if (box.width === 0) return;
    const share = Math.min(1, Math.max(0, (event.clientX - box.left) / box.width));
    setActive(Math.round(share * last));
  }

  function onKey(event: KeyboardEvent<HTMLDivElement>) {
    const from = index ?? last;
    const target = {
      ArrowLeft: from - 1, ArrowDown: from - 1, ArrowRight: from + 1, ArrowUp: from + 1,
      Home: 0, End: last,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    setActive(Math.min(last, Math.max(0, target)));
  }

  return (
    <div className="plays-chart">
      <div className="plays-chart-body">
        <div className="plays-chart-scale" aria-hidden="true">
          {ticks.map((tick) => (
            <span key={tick} style={{ top: `${y(tick)}%` }}>{formatCount(tick)}</span>
          ))}
        </div>
        <div
          className="plays-chart-plot"
          role="slider"
          tabIndex={0}
          aria-label="Plays per day"
          aria-readonly="true"
          aria-valuemin={0}
          aria-valuemax={last}
          aria-valuenow={index ?? last}
          aria-valuetext={`${formatDay(spoken.period)}: ${plural(spoken.plays)}`}
          onPointerMove={onPointer}
          onPointerDown={onPointer}
          onPointerLeave={() => setActive(null)}
          onFocus={() => setActive((current) => current ?? last)}
          onBlur={() => setActive(null)}
          onKeyDown={onKey}
        >
          <svg viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true">
            <defs>
              <linearGradient id={areaFill} x1="0" y1="0" x2="0" y2="1">
                <stop offset="0%" className="plays-chart-area-top" />
                <stop offset="100%" className="plays-chart-area-bottom" />
              </linearGradient>
            </defs>
            {ticks.map((tick) => (
              <line key={tick} className="plays-chart-grid" x1="0" x2="100" y1={y(tick)} y2={y(tick)} />
            ))}
            <path className="plays-chart-area" fill={`url(#${areaFill})`} d={`${line} L${x(last)},100 L${x(0)},100 Z`} />
            <path className="plays-chart-line" d={line} />
          </svg>
          {index !== null && point && (
            <>
              <span className="plays-chart-crosshair" style={{ left: `${x(index)}%` }} />
              <span className="plays-chart-dot" style={{ left: `${x(index)}%`, top: `${y(point.plays)}%` }} />
              {/* Shifted by its own share of the width, so it never leaves the plot. */}
              <span
                className="plays-chart-tooltip"
                style={{ left: `${x(index)}%`, transform: `translateX(-${x(index)}%)` }}
              >
                <strong>{plural(point.plays)}</strong>
                <span>{formatDay(point.period)}</span>
              </span>
            </>
          )}
        </div>
      </div>
      <div className="plays-chart-dates" aria-hidden="true">
        {labelled.map((i) => <span key={i}>{formatDay(points[i].period)}</span>)}
      </div>
      <details className="plays-chart-table">
        <summary>Show as table</summary>
        <table>
          <thead><tr><th scope="col">Day</th><th scope="col">Plays</th></tr></thead>
          <tbody>
            {points.map(({ period, plays }) => (
              <tr key={period}><th scope="row">{formatDay(period)}</th><td>{formatCount(plays)}</td></tr>
            ))}
          </tbody>
        </table>
      </details>
    </div>
  );
}
