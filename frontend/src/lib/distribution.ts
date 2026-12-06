/**
 * Turns a feature's drift result into the buckets a chart draws: exactly the
 * bins (numeric) or categories (categorical) that PSI or Jensen–Shannon
 * compared, with the reference and current share of each.
 */

import type { CategoricalDrift, NumericDrift } from "../api/index.ts";

export interface Bucket {
  label: string;
  reference: number;
  current: number;
  /** A category that never occurs in the reference data. */
  isNew: boolean;
}

/** Categorical charts show at most this many bars; the rest are combined into one. */
export const MAX_BARS = 30;

const edgeFormat = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 4 });

function edge(value: number): string {
  return edgeFormat.format(value);
}

/**
 * Bins are right-closed: `≤ e0`, `e0 – e1` (meaning e0 < x ≤ e1), …, `> e_last`.
 * Runs made before the engine returned edges get `Bin 1`, `Bin 2`, ….
 */
export function numericBuckets(drift: NumericDrift): Bucket[] {
  const edges = drift.bin_edges;
  return drift.reference_proportions.map((reference, index) => {
    let label: string;
    if (edges === undefined || edges.length !== drift.n_bins - 1) {
      label = `Bin ${String(index + 1)}`;
    } else if (index === 0) {
      label = `≤ ${edge(edges[0] ?? 0)}`;
    } else if (index === edges.length) {
      label = `> ${edge(edges[index - 1] ?? 0)}`;
    } else {
      label = `${edge(edges[index - 1] ?? 0)} – ${edge(edges[index] ?? 0)}`;
    }
    return { label, reference, current: drift.current_proportions[index] ?? 0, isNew: false };
  });
}

export function hasBinEdges(drift: NumericDrift): boolean {
  return drift.bin_edges !== undefined && drift.bin_edges.length === drift.n_bins - 1;
}

/**
 * One bucket per category; `null` is the engine's "other categories" bucket
 * (categories beyond the reference's kept ones). With more than `MAX_BARS`
 * buckets, the largest are kept in their original order and the rest are
 * combined into one bar, so the chart stays readable.
 */
export function categoricalBuckets(drift: CategoricalDrift): Bucket[] {
  const buckets = drift.categories.map((category, index) => {
    const reference = drift.reference_proportions[index] ?? 0;
    return {
      label: category ?? "Other categories",
      reference,
      current: drift.current_proportions[index] ?? 0,
      isNew: category !== null && reference === 0,
    };
  });
  if (buckets.length <= MAX_BARS) {
    return buckets;
  }
  const size = (bucket: Bucket) => Math.max(bucket.reference, bucket.current);
  const keep = new Set(
    buckets
      .map((bucket, index) => ({ index, size: size(bucket) }))
      .sort((a, b) => b.size - a.size || a.index - b.index)
      .slice(0, MAX_BARS - 1)
      .map((entry) => entry.index),
  );
  const kept = buckets.filter((_, index) => keep.has(index));
  const rest = buckets.filter((_, index) => !keep.has(index));
  return [
    ...kept,
    {
      label: `${String(rest.length)} smaller categories combined`,
      reference: rest.reduce((sum, bucket) => sum + bucket.reference, 0),
      current: rest.reduce((sum, bucket) => sum + bucket.current, 0),
      isNew: false,
    },
  ];
}

/** A round upper bound for the y axis, at least `value`: 0.37 -> 0.4, 0.12 -> 0.15. */
export function niceMax(value: number): number {
  if (value <= 0) {
    return 0.1;
  }
  const steps = [0.05, 0.1, 0.15, 0.2, 0.25, 0.3, 0.4, 0.5, 0.6, 0.8, 1];
  return steps.find((step) => step >= value - 1e-9) ?? 1;
}
