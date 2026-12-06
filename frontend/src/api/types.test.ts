/**
 * The types in `types.ts` against real responses recorded from the backend.
 *
 * For each object type, `fields<T>()(...)` lists its fields; the compiler
 * rejects the list if it misses a field of `T` or names one `T` does not
 * have. The tests then check that the recorded JSON has exactly those
 * fields. Together: a field added to or removed from the backend, but not
 * here, fails a test.
 */

import { fixture } from "./fixtures.ts";
import type {
  CategoricalDrift,
  CategoricalDriftTrend,
  DatasetView,
  Degradation,
  DriftConfig,
  DriftSummary,
  FeatureHistory,
  FeatureHistoryItem,
  FeatureResult,
  FeatureTrendResult,
  FeatureResults,
  JoinReport,
  Labels,
  MetricComparison,
  Model,
  NoiseFloorConfig,
  NumericDrift,
  NumericDriftTrend,
  Page,
  PerformanceBaseline,
  PerformanceConfig,
  PerformanceMetrics,
  Reference,
  ReferenceColumn,
  Run,
  RunError,
  RunResult,
  ValidationIssue,
} from "./types.ts";

type Missing<T, K extends readonly PropertyKey[]> = Exclude<keyof T, K[number]>;

/** The complete field list of `T`, checked by the compiler in both directions. */
function fields<T>() {
  return <const K extends readonly (keyof T)[]>(
    ...keys: K & ([Missing<T, K>] extends [never] ? unknown : { missing: Missing<T, K> })
  ): string[] => keys.map(String);
}

const MODEL = fields<Model>()(
  "id",
  "name",
  "taskType",
  "targetColumn",
  "predictionColumn",
  "recordIdColumn",
  "createdAt",
);
const PAGE = fields<Page<unknown>>()("items", "page", "size", "totalItems", "totalPages");
const DATASET = fields<DatasetView>()("id", "sha256", "byteSize", "originalFilename");
const REFERENCE = fields<Reference>()(
  "id",
  "modelId",
  "dataset",
  "rowCount",
  "engineVersion",
  "columns",
  "issues",
  "performanceBaseline",
  "createdAt",
);
const REFERENCE_COLUMN = fields<ReferenceColumn>()(
  "name",
  "logicalType",
  "role",
  "monitored",
  "excludedReason",
);
const BASELINE = fields<PerformanceBaseline>()("config", "metrics");
const PERFORMANCE_CONFIG = fields<PerformanceConfig>()(
  "min_evaluated",
  "probability_threshold",
  "positive_label",
  "degradation_tolerance",
);
const METRICS = fields<PerformanceMetrics>()(
  "status",
  "task_type",
  "reason",
  "n_evaluated",
  "n_missing_predictions",
  "n_invalid_predictions",
  "positive_label",
  "metrics",
  "notes",
);
const RUN = fields<Run>()(
  "id",
  "modelId",
  "referenceId",
  "currentDataset",
  "status",
  "requestedConfig",
  "result",
  "error",
  "createdAt",
  "startedAt",
  "finishedAt",
);
const RUN_RESULT = fields<RunResult>()(
  "engineVersion",
  "profileEngineVersion",
  "rowCount",
  "summary",
  "config",
  "issues",
  "warnings",
);
const RUN_ERROR = fields<RunError>()("type", "message", "details");
const SUMMARY = fields<DriftSummary>()(
  "n_features",
  "n_evaluated",
  "n_insufficient_data",
  "n_drifted",
  "n_with_quality_flags",
  "drift_share",
  "dataset_drift",
  "prediction_drift",
);
const DRIFT_CONFIG = fields<DriftConfig>()(
  "numeric",
  "categorical",
  "min_valid_count",
  "max_missing_rate_change",
  "dataset_drift_share",
);
const NUMERIC_CONFIG = fields<DriftConfig["numeric"]>()(
  "psi_threshold",
  "psi_epsilon",
  "noise_floor",
);
const CATEGORICAL_CONFIG = fields<DriftConfig["categorical"]>()(
  "js_threshold",
  "chi2_min_expected",
  "max_reported_unseen",
  "noise_floor",
);
const NOISE_FLOOR = fields<NoiseFloorConfig>()("quantile", "n_simulations", "seed");
const ISSUE = fields<ValidationIssue>()("code", "severity", "message", "column");
const FEATURE_RESULTS = fields<FeatureResults>()(
  "runId",
  "totalFeatures",
  "returnedFeatures",
  "features",
);
const FEATURE = fields<FeatureResult>()(
  "name",
  "logical_type",
  "role",
  "status",
  "drift_detected",
  "flags",
  "valid_count_current",
  "missing_rate_reference",
  "missing_rate_current",
  "invalid_rate_current",
  "drift",
);
const NUMERIC_DRIFT = fields<NumericDrift>()(
  "kind",
  "method",
  "psi",
  "threshold",
  "noise_floor",
  "effective_threshold",
  "drift_detected",
  "ks_statistic",
  "ks_p_value",
  "wasserstein_normalized",
  "reference_count",
  "reference_sample_size",
  "current_count",
  "n_bins",
  "bin_edges",
  "reference_proportions",
  "current_proportions",
);
const CATEGORICAL_DRIFT = fields<CategoricalDrift>()(
  "kind",
  "method",
  "js_distance",
  "threshold",
  "noise_floor",
  "effective_threshold",
  "drift_detected",
  "chi2_statistic",
  "chi2_p_value",
  "chi2_dof",
  "chi2_pooled",
  "reference_count",
  "current_count",
  "categories",
  "reference_proportions",
  "current_proportions",
  "unseen_categories",
  "n_unseen_categories",
  "reference_truncated",
  "warnings",
);
const FEATURE_HISTORY = fields<FeatureHistory>()(
  "modelId",
  "feature",
  "items",
  "page",
  "size",
  "totalItems",
  "totalPages",
);
const FEATURE_HISTORY_ITEM = fields<FeatureHistoryItem>()("runId", "status", "createdAt", "result");
const FEATURE_TREND = fields<FeatureTrendResult>()(
  "name",
  "logical_type",
  "role",
  "status",
  "drift_detected",
  "flags",
  "valid_count_current",
  "missing_rate_reference",
  "missing_rate_current",
  "invalid_rate_current",
  "drift",
);
const NUMERIC_TREND = fields<NumericDriftTrend>()(
  "kind",
  "method",
  "psi",
  "threshold",
  "noise_floor",
  "effective_threshold",
  "drift_detected",
  "ks_statistic",
  "ks_p_value",
  "wasserstein_normalized",
  "reference_count",
  "reference_sample_size",
  "current_count",
  "n_bins",
);
const CATEGORICAL_TREND = fields<CategoricalDriftTrend>()(
  "kind",
  "method",
  "js_distance",
  "threshold",
  "noise_floor",
  "effective_threshold",
  "drift_detected",
  "chi2_statistic",
  "chi2_p_value",
  "chi2_dof",
  "reference_count",
  "current_count",
  "n_unseen_categories",
  "reference_truncated",
  "warnings",
);
const LABELS = fields<Labels>()(
  "id",
  "runId",
  "dataset",
  "engineVersion",
  "join",
  "metrics",
  "degradation",
  "config",
  "createdAt",
);
const JOIN = fields<JoinReport>()(
  "n_current_rows",
  "n_label_rows",
  "n_current_without_id",
  "n_labels_without_id",
  "n_matched",
  "n_missing_labels",
  "n_invalid_labels",
  "n_joined",
  "n_unmatched_labels",
  "join_rate",
);
const DEGRADATION = fields<Degradation>()("status", "reason", "tolerance", "degraded", "metrics");
const COMPARISON = fields<MetricComparison>()(
  "metric",
  "baseline",
  "current",
  "relative_change",
  "degraded",
  "note",
);

/** Fixture body, typed loosely for structural checks. */
type Json = Record<string, unknown>;

function body(name: string): Json {
  return fixture(name).body as Json;
}

function at(value: unknown, key: string): Json {
  return (value as Json)[key] as Json;
}

function list(value: unknown): Json[] {
  expect(Array.isArray(value)).toBe(true);
  return value as Json[];
}

function expectFields(value: unknown, expected: string[]) {
  expect(Object.keys(value as Json).sort()).toEqual([...expected].sort());
}

describe("types match recorded backend responses", () => {
  it("model and model page", () => {
    expectFields(body("model"), MODEL);
    expectFields(body("model-created"), MODEL);
    const page = body("model-page");
    expectFields(page, PAGE);
    for (const item of list(page["items"])) {
      expectFields(item, MODEL);
    }
  });

  it("reference, its columns and performance baseline", () => {
    const reference = body("reference");
    expectFields(reference, REFERENCE);
    expectFields(reference["dataset"], DATASET);
    for (const column of list(reference["columns"])) {
      expectFields(column, REFERENCE_COLUMN);
    }
    const baseline = at(reference, "performanceBaseline");
    expectFields(baseline, BASELINE);
    expectFields(baseline["config"], PERFORMANCE_CONFIG);
    expectFields(baseline["metrics"], METRICS);
    expectFields(body("reference-created"), REFERENCE);
  });

  it("pending, succeeded and failed runs", () => {
    expectFields(body("run-accepted"), RUN);

    const succeeded = body("run-succeeded");
    expectFields(succeeded, RUN);
    expectFields(succeeded["currentDataset"], DATASET);
    const result = at(succeeded, "result");
    expectFields(result, RUN_RESULT);
    expectFields(result["summary"], SUMMARY);
    const config = at(result, "config");
    expectFields(config, DRIFT_CONFIG);
    expectFields(config["numeric"], NUMERIC_CONFIG);
    expectFields(config["categorical"], CATEGORICAL_CONFIG);
    expectFields(at(config, "numeric")["noise_floor"], NOISE_FLOOR);

    const failed = body("run-failed");
    expectFields(failed, RUN);
    const error = at(failed, "error");
    expectFields(error, RUN_ERROR);
    for (const issue of list(error["details"])) {
      expectFields(issue, ISSUE);
    }
  });

  it("run page", () => {
    const page = body("run-page");
    expectFields(page, PAGE);
    for (const run of list(page["items"])) {
      expectFields(run, RUN);
    }
  });

  it("per-feature results, numeric and categorical", () => {
    const results = body("run-features");
    expectFields(results, FEATURE_RESULTS);
    const kinds = new Set<string>();
    for (const feature of list(results["features"])) {
      expectFields(feature, FEATURE);
      const drift = at(feature, "drift");
      kinds.add(String(drift["kind"]));
      expectFields(drift, drift["kind"] === "numeric" ? NUMERIC_DRIFT : CATEGORICAL_DRIFT);
    }
    expect(kinds).toEqual(new Set(["numeric", "categorical"]));
  });

  it("labels: join report, metrics, degradation, config", () => {
    const labels = body("labels");
    expectFields(labels, LABELS);
    expectFields(labels["dataset"], DATASET);
    expectFields(labels["join"], JOIN);
    expectFields(labels["metrics"], METRICS);
    expectFields(labels["config"], PERFORMANCE_CONFIG);
    const degradation = at(labels, "degradation");
    expectFields(degradation, DEGRADATION);
    for (const comparison of list(degradation["metrics"])) {
      expectFields(comparison, COMPARISON);
    }
  });

  it("feature history: items and trend results without distributions", () => {
    for (const [name, drift] of [
      ["feature-history", NUMERIC_TREND],
      ["feature-history-categorical", CATEGORICAL_TREND],
    ] as const) {
      const history = body(name);
      expectFields(history, FEATURE_HISTORY);
      const results = list(history["items"]).flatMap((item) => {
        expectFields(item, FEATURE_HISTORY_ITEM);
        return item["result"] === null ? [] : [at(item, "result")];
      });
      expect(results.length).toBeGreaterThan(0);
      for (const result of results) {
        expectFields(result, FEATURE_TREND);
        expectFields(result["drift"], drift);
      }
    }
  });
});
