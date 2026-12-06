import type { FeatureHistory, Page, Run } from "../api/index.ts";
import { fixtureBody } from "../test/renderApp.tsx";
import { driftShareTrend, featureTrend, niceCeiling, statisticName } from "./trend.ts";

const runs = () => (fixtureBody("run-page") as Page<Run>).items;
const numericHistory = () => fixtureBody("feature-history") as FeatureHistory;
const categoricalHistory = () => fixtureBody("feature-history-categorical") as FeatureHistory;

describe("driftShareTrend", () => {
  it("puts the oldest run first and leaves runs without results as gaps", () => {
    const items = runs();
    const points = driftShareTrend(items);

    expect(points.map((point) => point.runId)).toEqual(items.map((run) => run.id).reverse());
    for (const point of points) {
      const run = items.find((item) => item.id === point.runId) as Run;
      if (run.result) {
        expect(point.value).toBe(run.result.summary.drift_share);
        expect(point.threshold).toBe(run.result.config.dataset_drift_share);
        expect(point.flagged).toBe(run.result.summary.dataset_drift === true);
      } else {
        expect(point).toMatchObject({ value: null, threshold: null, flagged: false });
      }
    }
    expect(points.filter((point) => point.flagged)).toHaveLength(1);
  });
});

describe("featureTrend", () => {
  it("uses PSI for numeric features and the effective threshold", () => {
    const history = numericHistory();
    const points = featureTrend(history);

    expect(points.map((point) => point.runId)).toEqual(
      history.items.map((item) => item.runId).reverse(),
    );
    const evaluated = history.items.find((item) => item.result?.drift);
    const drift = evaluated?.result?.drift;
    expect(drift?.kind).toBe("numeric");
    const point = points.find((p) => p.runId === evaluated?.runId);
    expect(point?.value).toBe(drift?.kind === "numeric" ? drift.psi : undefined);
    expect(point?.threshold).toBe(drift?.effective_threshold);
    expect(statisticName(history)).toBe("PSI");
  });

  it("uses the Jensen–Shannon distance for categorical features", () => {
    const history = categoricalHistory();
    const evaluated = history.items.find((item) => item.result?.drift);
    const drift = evaluated?.result?.drift;

    expect(drift?.kind).toBe("categorical");
    expect(featureTrend(history).find((p) => p.runId === evaluated?.runId)?.value).toBe(
      drift?.kind === "categorical" ? drift.js_distance : undefined,
    );
    expect(statisticName(history)).toBe("Jensen–Shannon distance");
  });

  it("has no statistic when no run has drift results for the feature", () => {
    const history = numericHistory();
    history.items = history.items.map((item) => ({ ...item, result: null }));

    expect(statisticName(history)).toBeNull();
    expect(featureTrend(history).every((point) => point.value === null)).toBe(true);
  });
});

describe("niceCeiling", () => {
  it.each([
    [0, 1],
    [0.03, 0.05],
    [0.2, 0.2],
    [0.21, 0.25],
    [0.917, 1],
    [1.48, 2],
    [3, 5],
    [7, 10],
  ])("niceCeiling(%d) = %d", (value, expected) => {
    expect(niceCeiling(value)).toBeCloseTo(expected);
  });
});
