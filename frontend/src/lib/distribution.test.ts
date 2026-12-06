import type { CategoricalDrift, NumericDrift } from "../api/index.ts";
import {
  MAX_BARS,
  categoricalBuckets,
  hasBinEdges,
  niceMax,
  numericBuckets,
} from "./distribution.ts";

function numeric(
  edges: number[] | undefined,
  reference: number[],
  current: number[],
): NumericDrift {
  const drift: NumericDrift = {
    kind: "numeric",
    method: "psi",
    psi: 0.3,
    threshold: 0.2,
    noise_floor: null,
    effective_threshold: 0.2,
    drift_detected: true,
    ks_statistic: 0.2,
    ks_p_value: 0.01,
    wasserstein_normalized: 0.5,
    reference_count: 1000,
    reference_sample_size: 1000,
    current_count: 500,
    n_bins: reference.length,
    reference_proportions: reference,
    current_proportions: current,
  };
  if (edges !== undefined) {
    drift.bin_edges = edges;
  }
  return drift;
}

function categorical(
  categories: (string | null)[],
  reference: number[],
  current: number[],
): CategoricalDrift {
  return {
    kind: "categorical",
    method: "jensen_shannon",
    js_distance: 0.2,
    threshold: 0.1,
    noise_floor: null,
    effective_threshold: 0.1,
    drift_detected: true,
    chi2_statistic: null,
    chi2_p_value: null,
    chi2_dof: null,
    chi2_pooled: [],
    reference_count: 1000,
    current_count: 500,
    categories,
    reference_proportions: reference,
    current_proportions: current,
    unseen_categories: [],
    n_unseen_categories: 0,
    reference_truncated: false,
    warnings: [],
  };
}

describe("numericBuckets", () => {
  it("labels right-closed bins from the interior edges", () => {
    const buckets = numericBuckets(numeric([10, 20.5], [0.3, 0.4, 0.3], [0.1, 0.2, 0.7]));

    expect(buckets.map((bucket) => bucket.label)).toEqual(["≤ 10", "10 – 20.5", "> 20.5"]);
    expect(buckets.map((bucket) => [bucket.reference, bucket.current])).toEqual([
      [0.3, 0.1],
      [0.4, 0.2],
      [0.3, 0.7],
    ]);
    expect(buckets.some((bucket) => bucket.isNew)).toBe(false);
  });

  it("numbers the bins of runs made before edges were returned", () => {
    const drift = numeric(undefined, [0.5, 0.5], [0.2, 0.8]);

    expect(numericBuckets(drift).map((bucket) => bucket.label)).toEqual(["Bin 1", "Bin 2"]);
    expect(hasBinEdges(drift)).toBe(false);
    expect(hasBinEdges(numeric([1], [0.5, 0.5], [0.2, 0.8]))).toBe(true);
  });

  it("does not trust edges whose count does not match the bins", () => {
    const drift = numeric([1, 2, 3], [0.5, 0.5], [0.2, 0.8]);

    expect(hasBinEdges(drift)).toBe(false);
    expect(numericBuckets(drift)[0]?.label).toBe("Bin 1");
  });
});

describe("categoricalBuckets", () => {
  it("names the 'other' bucket and marks categories new to the current data", () => {
    const buckets = categoricalBuckets(
      categorical(["east", "west", "central", null], [0.5, 0.4, 0, 0.1], [0.3, 0.3, 0.3, 0.1]),
    );

    expect(buckets.map((bucket) => [bucket.label, bucket.isNew])).toEqual([
      ["east", false],
      ["west", false],
      ["central", true],
      ["Other categories", false],
    ]);
  });

  it(`keeps the ${String(MAX_BARS - 1)} largest categories in order and combines the rest`, () => {
    const n = MAX_BARS + 10;
    const categories = Array.from({ length: n }, (_, index) => `c${String(index)}`);
    // Category i has share proportional to i, so the largest are the last ones.
    const total = (n * (n - 1)) / 2;
    const shares = categories.map((_, index) => index / total);
    const buckets = categoricalBuckets(categorical(categories, shares, shares));

    expect(buckets).toHaveLength(MAX_BARS);
    expect(buckets.slice(0, -1).map((bucket) => bucket.label)).toEqual(
      categories.slice(n - (MAX_BARS - 1)),
    );
    const combined = buckets.at(-1);
    expect(combined?.label).toBe("11 smaller categories combined");
    const sum = buckets.reduce((acc, bucket) => acc + bucket.reference, 0);
    expect(sum).toBeCloseTo(1);
  });
});

describe("niceMax", () => {
  it.each([
    [0, 0.1],
    [0.01, 0.05],
    [0.1, 0.1],
    [0.12, 0.15],
    [0.37, 0.4],
    [0.9, 1],
    [1, 1],
  ])("niceMax(%d) = %d", (value, expected) => {
    expect(niceMax(value)).toBe(expected);
  });
});
