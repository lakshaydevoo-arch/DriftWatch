/**
 * A value per run over time, against the threshold it had to cross, in plain
 * SVG. Runs are equally spaced in submission order (they are batches, not
 * samples of a continuous signal); runs with nothing to plot leave a gap.
 * Points that crossed their threshold are filled. The runs table under the
 * chart has the same data in text.
 */

import { useId } from "react";
import { formatInstant } from "../lib/format.ts";
import { niceCeiling, type TrendPoint } from "../lib/trend.ts";

const WIDTH = 640;
const HEIGHT = 200;
const MARGIN = { top: 10, right: 12, bottom: 28, left: 52 };

export function TrendChart({
  title,
  points,
  valueName,
  format,
  maxValue,
}: {
  title: string;
  points: TrendPoint[];
  valueName: string;
  format: (value: number) => string;
  /** Fixed axis maximum (e.g. 1 for shares); otherwise from the data. */
  maxValue?: number;
}) {
  const captionId = useId();
  const plotted = points.flatMap((point) => [point.value, point.threshold]);
  const top =
    maxValue ??
    niceCeiling(Math.max(0, ...plotted.filter((value): value is number => value !== null)));
  const plotWidth = WIDTH - MARGIN.left - MARGIN.right;
  const plotHeight = HEIGHT - MARGIN.top - MARGIN.bottom;
  const x = (index: number) =>
    MARGIN.left + (points.length <= 1 ? plotWidth / 2 : (index / (points.length - 1)) * plotWidth);
  const y = (value: number) => MARGIN.top + plotHeight - (Math.min(value, top) / top) * plotHeight;

  const valueLine = segments(points, (point) => point.value);
  const thresholdLine = segments(points, (point) => point.threshold);
  const flagged = points.filter((point) => point.flagged).length;
  const evaluated = points.filter((point) => point.value !== null).length;
  const labelled = [0, Math.floor((points.length - 1) / 2), points.length - 1].filter(
    (index, position, all) => index >= 0 && all.indexOf(index) === position,
  );

  return (
    <figure className="chart" aria-labelledby={captionId}>
      <figcaption id={captionId}>{title}</figcaption>
      <div className="chart-legend" aria-hidden="true">
        <span className="legend-swatch legend-current" /> {valueName}
        <span className="legend-swatch legend-threshold" /> Threshold
        <span className="legend-swatch legend-flagged" /> Drift
      </div>
      <svg
        viewBox={`0 0 ${String(WIDTH)} ${String(HEIGHT)}`}
        role="img"
        aria-label={`${title}: ${String(evaluated)} of ${String(points.length)} runs have a value; ${String(flagged)} crossed the threshold. The runs table below lists every run.`}
      >
        {[0, top / 2, top].map((tick) => (
          <g key={tick}>
            <line
              className="chart-grid"
              x1={MARGIN.left}
              x2={WIDTH - MARGIN.right}
              y1={y(tick)}
              y2={y(tick)}
            />
            <text className="chart-axis" x={MARGIN.left - 6} y={y(tick) + 4} textAnchor="end">
              {format(tick)}
            </text>
          </g>
        ))}
        {thresholdLine.map((segment, index) => (
          <polyline
            key={`t${String(index)}`}
            className="trend-threshold"
            points={segment.map(([i, v]) => `${String(x(i))},${String(y(v))}`).join(" ")}
          />
        ))}
        {valueLine.map((segment, index) => (
          <polyline
            key={`v${String(index)}`}
            className="trend-line"
            points={segment.map(([i, v]) => `${String(x(i))},${String(y(v))}`).join(" ")}
          />
        ))}
        {points.map((point, index) =>
          point.value === null ? null : (
            <circle
              key={point.runId}
              className={point.flagged ? "trend-point trend-point-flagged" : "trend-point"}
              cx={x(index)}
              cy={y(point.value)}
              r={point.flagged ? 4.5 : 3.5}
            >
              <title>
                {`${formatInstant(point.createdAt)}: ${valueName} ${format(point.value)}` +
                  (point.threshold === null ? "" : `, threshold ${format(point.threshold)}`) +
                  (point.flagged ? " (drift)" : "")}
              </title>
            </circle>
          ),
        )}
        {labelled.map((index) => {
          const point = points[index];
          return point ? (
            <text
              key={`x${String(index)}`}
              className="chart-axis"
              x={x(index)}
              y={HEIGHT - 8}
              textAnchor={
                points.length === 1
                  ? "middle"
                  : index === 0
                    ? "start"
                    : index === points.length - 1
                      ? "end"
                      : "middle"
              }
            >
              {formatInstant(point.createdAt)}
            </text>
          ) : null;
        })}
      </svg>
    </figure>
  );
}

/** Consecutive runs with a value, as separate line segments (a gap breaks the line). */
function segments(
  points: TrendPoint[],
  pick: (point: TrendPoint) => number | null,
): [number, number][][] {
  const result: [number, number][][] = [];
  let current: [number, number][] = [];
  points.forEach((point, index) => {
    const value = pick(point);
    if (value === null) {
      if (current.length > 0) {
        result.push(current);
      }
      current = [];
    } else {
      current.push([index, value]);
    }
  });
  if (current.length > 0) {
    result.push(current);
  }
  return result;
}
