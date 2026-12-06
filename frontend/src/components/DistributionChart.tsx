/**
 * Reference vs. current share per bucket, as grouped bars in plain SVG.
 *
 * Numeric bins are quantile bins of the reference, so the reference bars are
 * about equally tall by construction and the current bars show where the new
 * data moved. Bars are equally wide per bin (not per value range): this is
 * exactly what PSI compares. The same numbers are available as a table.
 */

import { useId } from "react";
import { formatShare } from "../lib/format.ts";
import { niceMax, type Bucket } from "../lib/distribution.ts";

const WIDTH = 640;
const HEIGHT = 220;
const MARGIN = { top: 10, right: 10, bottom: 70, left: 44 };

export function DistributionChart({ title, buckets }: { title: string; buckets: Bucket[] }) {
  const top = niceMax(
    Math.max(0, ...buckets.flatMap((bucket) => [bucket.reference, bucket.current])),
  );
  const plotWidth = WIDTH - MARGIN.left - MARGIN.right;
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const slot = plotWidth / Math.max(buckets.length, 1);
  const bar = Math.max(1, Math.min(18, (slot - 4) / 2));
  const y = (share: number) => MARGIN.top + plotHeight - (share / top) * plotHeight;
  const ticks = [0, top / 2, top];
  const showEvery = Math.ceil(buckets.length / 16);
  const captionId = useId();
  const newCount = buckets.filter((bucket) => bucket.isNew).length;

  return (
    <figure className="chart" aria-labelledby={captionId}>
      <figcaption id={captionId}>{title}</figcaption>
      <div className="chart-legend" aria-hidden="true">
        <span className="legend-swatch legend-reference" /> Reference
        <span className="legend-swatch legend-current" /> Current
      </div>
      <svg
        viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
        role="img"
        aria-label={`${title}: reference and current share of rows in ${String(buckets.length)} buckets. The values are in the table below.`}
      >
        {ticks.map((tick) => (
          <g key={tick}>
            <line
              className="chart-grid"
              x1={MARGIN.left}
              x2={WIDTH - MARGIN.right}
              y1={y(tick)}
              y2={y(tick)}
            />
            <text className="chart-axis" x={MARGIN.left - 6} y={y(tick) + 4} textAnchor="end">
              {formatShare(tick)}
            </text>
          </g>
        ))}
        {buckets.map((bucket, index) => {
          const center = MARGIN.left + slot * (index + 0.5);
          return (
            <g key={index}>
              <rect
                className="bar-reference"
                x={center - bar}
                y={y(bucket.reference)}
                width={bar}
                height={y(0) - y(bucket.reference)}
              >
                <title>{`${bucket.label}: reference ${formatShare(bucket.reference)}`}</title>
              </rect>
              <rect
                className="bar-current"
                x={center}
                y={y(bucket.current)}
                width={bar}
                height={y(0) - y(bucket.current)}
              >
                <title>{`${bucket.label}: current ${formatShare(bucket.current)}`}</title>
              </rect>
              {index % showEvery === 0 && (
                <text
                  className="chart-axis"
                  transform={`translate(${String(center)} ${String(y(0) + 10)}) rotate(-35)`}
                  textAnchor="end"
                >
                  {truncate(bucket.label) + (bucket.isNew ? " *" : "")}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      {newCount > 0 && <p className="muted chart-note">* Not in the reference data.</p>}
      <details className="chart-table">
        <summary>Show values</summary>
        <table className="data-table data-table-compact">
          <thead>
            <tr>
              <th scope="col">Bucket</th>
              <th scope="col" className="numeric">
                Reference
              </th>
              <th scope="col" className="numeric">
                Current
              </th>
            </tr>
          </thead>
          <tbody>
            {buckets.map((bucket, index) => (
              <tr key={index}>
                <th scope="row">
                  {bucket.label}
                  {bucket.isNew && <span className="muted"> (new)</span>}
                </th>
                <td className="numeric">{formatShare(bucket.reference)}</td>
                <td className="numeric">{formatShare(bucket.current)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </figure>
  );
}

function truncate(label: string): string {
  return label.length > 18 ? `${label.slice(0, 17)}…` : label;
}
