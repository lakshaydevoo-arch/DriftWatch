/**
 * Turns a page of runs (newest first, as the API returns them) into chart
 * points (oldest first, left to right). One point per run, so failed or
 * unfinished runs and runs without the feature stay visible as gaps.
 */

import type { FeatureHistory, Run } from "../api/index.ts";

export interface TrendPoint {
  runId: string;
  createdAt: string;
  /** `null`: nothing to plot for this run (a gap in the line). */
  value: number | null;
  /** The bar the value had to cross for this run, if any. */
  threshold: number | null;
  /** Crossed it (drift). */
  flagged: boolean;
}

/** Input-feature drift share per run, against the run's dataset-drift share. */
export function driftShareTrend(runs: Run[]): TrendPoint[] {
  return [...runs].reverse().map((run) => {
    const result = run.result;
    return {
      runId: run.id,
      createdAt: run.createdAt,
      value: result?.summary.drift_share ?? null,
      threshold: result?.config.dataset_drift_share ?? null,
      flagged: result?.summary.dataset_drift === true,
    };
  });
}

/** One feature's drift statistic per run, against its effective threshold. */
export function featureTrend(history: FeatureHistory): TrendPoint[] {
  return [...history.items].reverse().map((item) => {
    const drift = item.result?.drift ?? null;
    return {
      runId: item.runId,
      createdAt: item.createdAt,
      value: drift === null ? null : drift.kind === "numeric" ? drift.psi : drift.js_distance,
      threshold: drift?.effective_threshold ?? null,
      flagged: item.result?.drift_detected === true,
    };
  });
}

/** The statistic a feature's history uses, from its most recent evaluated run. */
export function statisticName(history: FeatureHistory): string | null {
  const drift = history.items.find((item) => item.result?.drift)?.result?.drift;
  if (!drift) {
    return null;
  }
  return drift.kind === "numeric" ? "PSI" : "Jensen–Shannon distance";
}

/** A round axis maximum at or above `value`: 1, 2, 2.5 or 5 times a power of ten. */
export function niceCeiling(value: number): number {
  if (!(value > 0)) {
    return 1;
  }
  const power = 10 ** Math.floor(Math.log10(value));
  const step = [1, 2, 2.5, 5, 10].find((factor) => factor * power >= value - 1e-12) ?? 10;
  return step * power;
}
