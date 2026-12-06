/**
 * Types for the backend's REST API (`/api/v1`).
 *
 * Two naming styles appear on purpose, exactly as the backend sends them:
 *
 * - objects the backend owns (models, references, runs, labels) are
 *   camelCase;
 * - analytics-engine payloads the backend stores and passes through unchanged
 *   (run summary and config, per-feature results, join report, metrics,
 *   degradation, baseline) keep the engine's snake_case (decision D7).
 *
 * Timestamps are ISO 8601 strings in UTC; ids are UUID strings. Fields the
 * backend may send as `null` are typed `| null`, never optional.
 *
 * The fixtures in `__fixtures__/` are real responses recorded from a running
 * backend (`scripts/record-fixtures.py`); `types.test.ts` checks that every
 * field listed here appears in them and that they have no field missing here.
 */

export type Uuid = string;
/** ISO 8601 instant, e.g. `2026-12-05T18:18:46.386823Z`. */
export type Instant = string;

/** Any JSON value, for fields whose shape the API does not fix. */
export type JsonValue =
  string | number | boolean | null | JsonValue[] | { [key: string]: JsonValue };

/** One page of a list. Same shape for models and runs. */
export interface Page<T> {
  items: T[];
  /** Zero-based page number. */
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
}

// ---------------------------------------------------------------- models

export type TaskType = "BINARY_CLASSIFICATION" | "MULTICLASS_CLASSIFICATION" | "REGRESSION";

export interface Model {
  id: Uuid;
  name: string;
  taskType: TaskType;
  targetColumn: string | null;
  predictionColumn: string | null;
  recordIdColumn: string | null;
  createdAt: Instant;
}

/** Body of `POST /api/v1/models`. Optional columns are left out, not sent as `null`. */
export interface CreateModelRequest {
  /** 1-100 lowercase letters, digits or hyphens, e.g. `credit-risk-v2`. */
  name: string;
  taskType: TaskType;
  targetColumn?: string;
  predictionColumn?: string;
  recordIdColumn?: string;
}

// ---------------------------------------------------------------- datasets

/** An uploaded file (reference, current batch or labels). */
export interface DatasetView {
  id: Uuid;
  sha256: string;
  byteSize: number;
  originalFilename: string | null;
}

// ---------------------------------------------------------------- engine payloads (snake_case)

export type LogicalType = "numeric" | "categorical" | "boolean" | "datetime" | "unknown";
export type ColumnRole = "feature" | "prediction" | "target" | "record_id";
export type ExclusionReason =
  | "all_missing"
  | "datetime_not_supported"
  | "likely_identifier"
  | "user_excluded"
  | "target_column"
  | "record_id";

export type IssueCode =
  | "missing_column"
  | "missing_excluded_column"
  | "extra_column"
  | "schema_violation"
  | "empty_batch";

/** A validation finding about an uploaded dataset. */
export interface ValidationIssue {
  code: IssueCode;
  severity: "error" | "warning";
  message: string;
  column: string | null;
}

export interface NoiseFloorConfig {
  quantile: number;
  n_simulations: number;
  seed: number;
}

/** The complete drift configuration a run used (defaults filled in). */
export interface DriftConfig {
  numeric: {
    psi_threshold: number;
    psi_epsilon: number;
    noise_floor: NoiseFloorConfig | null;
  };
  categorical: {
    js_threshold: number;
    chi2_min_expected: number;
    max_reported_unseen: number;
    noise_floor: NoiseFloorConfig | null;
  };
  min_valid_count: number;
  max_missing_rate_change: number;
  dataset_drift_share: number;
}

/** Run-level counts. Input features only; the prediction is `prediction_drift`. */
export interface DriftSummary {
  n_features: number;
  n_evaluated: number;
  n_insufficient_data: number;
  n_drifted: number;
  n_with_quality_flags: number;
  /** Share of evaluated input features with drift; `null` if none was evaluated. */
  drift_share: number | null;
  dataset_drift: boolean | null;
  /** `null` when the model has no prediction column or it had too little data. */
  prediction_drift: boolean | null;
}

export type QualityFlag =
  "schema_violation" | "missing_rate_change" | "constant_in_reference" | "unseen_categories";

export interface NumericDrift {
  kind: "numeric";
  method: "psi";
  psi: number;
  threshold: number;
  noise_floor: number | null;
  effective_threshold: number;
  drift_detected: boolean;
  ks_statistic: number;
  ks_p_value: number;
  /** `null` when the reference is constant. */
  wasserstein_normalized: number | null;
  reference_count: number;
  reference_sample_size: number;
  current_count: number;
  n_bins: number;
  /**
   * The reference's interior quantile edges, `n_bins - 1` of them; bins are
   * right-closed: (-inf, e0], (e0, e1], ..., (e_last, inf). Absent in runs
   * made before the engine returned them (task 4.5): the backend returns
   * stored results unchanged.
   */
  bin_edges?: number[];
  /** One per bin. */
  reference_proportions: number[];
  current_proportions: number[];
}

export interface CategoricalDrift {
  kind: "categorical";
  method: "jensen_shannon";
  js_distance: number;
  threshold: number;
  noise_floor: number | null;
  effective_threshold: number;
  drift_detected: boolean;
  chi2_statistic: number | null;
  chi2_p_value: number | null;
  chi2_dof: number | null;
  chi2_pooled: (string | null)[];
  reference_count: number;
  current_count: number;
  /** Bucket labels; `null` is the "other categories" bucket. */
  categories: (string | null)[];
  reference_proportions: number[];
  current_proportions: number[];
  unseen_categories: string[];
  n_unseen_categories: number;
  reference_truncated: boolean;
  warnings: string[];
}

/** One monitored column of a run (`GET /api/v1/runs/{id}/features`). */
export interface FeatureResult {
  name: string;
  logical_type: LogicalType;
  role: ColumnRole;
  status: "evaluated" | "insufficient_data";
  drift_detected: boolean;
  flags: QualityFlag[];
  valid_count_current: number;
  missing_rate_reference: number;
  missing_rate_current: number | null;
  invalid_rate_current: number | null;
  /** Discriminate on `kind`. `null` when there was too little data. */
  drift: NumericDrift | CategoricalDrift | null;
}

/** Rules for performance metrics and degradation. */
export interface PerformanceConfig {
  min_evaluated: number;
  probability_threshold: number;
  positive_label: string | null;
  degradation_tolerance: number;
}

export type EngineTaskType = "binary_classification" | "multiclass_classification" | "regression";

export interface PerformanceMetrics {
  status: "evaluated" | "insufficient_data" | "unavailable";
  task_type: EngineTaskType | null;
  reason: string | null;
  n_evaluated: number;
  n_missing_predictions: number;
  n_invalid_predictions: number;
  positive_label: string | null;
  /**
   * By name: accuracy, precision, recall, f1, roc_auc (binary); accuracy,
   * f1_macro, f1_weighted (multiclass); mae, rmse, r2 (regression).
   * `null` where a metric is undefined for the data.
   */
  metrics: Record<string, number | null>;
  notes: string[];
}

/** The model's performance on its own reference data. */
export interface PerformanceBaseline {
  config: PerformanceConfig;
  metrics: PerformanceMetrics;
}

export interface MetricComparison {
  metric: string;
  baseline: number | null;
  current: number | null;
  /** Positive = worse than the baseline. */
  relative_change: number | null;
  degraded: boolean | null;
  note: string | null;
}

export interface Degradation {
  status: "compared" | "no_baseline" | "not_comparable";
  reason: string | null;
  tolerance: number;
  degraded: boolean | null;
  metrics: MetricComparison[];
}

/** How labels matched the run's batch, by record id. */
export interface JoinReport {
  n_current_rows: number;
  n_label_rows: number;
  n_current_without_id: number;
  n_labels_without_id: number;
  n_matched: number;
  n_missing_labels: number;
  n_invalid_labels: number;
  n_joined: number;
  n_unmatched_labels: number;
  /** `n_joined / n_current_rows`; `null` for an empty batch. */
  join_rate: number | null;
}

// ---------------------------------------------------------------- references

export interface ReferenceColumn {
  name: string;
  logicalType: LogicalType;
  role: ColumnRole;
  monitored: boolean;
  excludedReason: ExclusionReason | null;
}

export interface Reference {
  id: Uuid;
  modelId: Uuid;
  dataset: DatasetView;
  rowCount: number;
  engineVersion: string;
  columns: ReferenceColumn[];
  issues: ValidationIssue[];
  /** `null` when the reference has no prediction and target columns. */
  performanceBaseline: PerformanceBaseline | null;
  createdAt: Instant;
}

// ---------------------------------------------------------------- runs

export type RunStatus = "PENDING" | "RUNNING" | "SUCCEEDED" | "FAILED";

export interface RunResult {
  engineVersion: string;
  profileEngineVersion: string | null;
  rowCount: number;
  summary: DriftSummary;
  config: DriftConfig;
  issues: ValidationIssue[];
  warnings: string[];
}

export interface RunError {
  /** Problem type URI; branch on this (see `problemKind`), never on `message`. */
  type: string;
  message: string | null;
  /** Structured details from the engine; the shape depends on `type`. */
  details: JsonValue;
}

/**
 * A monitoring run. `result` is set only when `SUCCEEDED`, `error` only when
 * `FAILED`; both are `null` while the run is `PENDING` or `RUNNING`.
 */
export interface Run {
  id: Uuid;
  modelId: Uuid;
  referenceId: Uuid;
  currentDataset: DatasetView;
  status: RunStatus;
  /** The `config` sent with the upload, if any (before defaults). */
  requestedConfig: JsonValue;
  result: RunResult | null;
  error: RunError | null;
  createdAt: Instant;
  startedAt: Instant | null;
  finishedAt: Instant | null;
}

export interface FeatureResults {
  runId: Uuid;
  /** Features in the run, before `drifted` filtering. */
  totalFeatures: number;
  returnedFeatures: number;
  features: FeatureResult[];
}

/** A numeric drift result as the feature history returns it: statistics only. */
export type NumericDriftTrend = Omit<
  NumericDrift,
  "bin_edges" | "reference_proportions" | "current_proportions"
>;

/** A categorical drift result as the feature history returns it: statistics only. */
export type CategoricalDriftTrend = Omit<
  CategoricalDrift,
  | "categories"
  | "reference_proportions"
  | "current_proportions"
  | "unseen_categories"
  | "chi2_pooled"
>;

/** A run's stored result for one feature, without the per-bin and per-category arrays. */
export interface FeatureTrendResult extends Omit<FeatureResult, "drift"> {
  drift: NumericDriftTrend | CategoricalDriftTrend | null;
}

export interface FeatureHistoryItem {
  runId: Uuid;
  status: RunStatus;
  createdAt: Instant;
  /** `null` when the run did not succeed or did not monitor the feature. */
  result: FeatureTrendResult | null;
}

/**
 * One feature across a model's runs (`GET /api/v1/models/{id}/feature-history`):
 * the same runs, order and paging as the run history.
 */
export interface FeatureHistory {
  modelId: Uuid;
  feature: string;
  items: FeatureHistoryItem[];
  page: number;
  size: number;
  totalItems: number;
  totalPages: number;
}

// ---------------------------------------------------------------- labels

export interface Labels {
  id: Uuid;
  runId: Uuid;
  dataset: DatasetView;
  engineVersion: string;
  join: JoinReport;
  /** `null` for uploads made before metrics existed. */
  metrics: PerformanceMetrics | null;
  /** `null` for uploads made before degradation existed. */
  degradation: Degradation | null;
  config: PerformanceConfig | null;
  createdAt: Instant;
}

// ---------------------------------------------------------------- request options

type DeepPartial<T> = { [K in keyof T]?: T[K] extends object | null ? DeepPartial<T[K]> : T[K] };

/**
 * Optional `options` for registering a reference. The model's columns and
 * task come from the model itself; the backend rejects them here.
 */
export interface ProfileOptions {
  /** Force a logical type for named columns. */
  overrides?: Record<string, Exclude<LogicalType, "unknown">>;
  /** Columns kept in the schema but not monitored. */
  exclude?: string[];
  profile?: { n_bins?: number; sample_size?: number; max_categories?: number; seed?: number };
  /** Rules for the performance baseline (and, by default, later label uploads). */
  performance?: Partial<PerformanceConfig>;
}

/** Optional `config` for a run: any subset of `DriftConfig`; the rest are defaults. */
export type DriftConfigInput = DeepPartial<DriftConfig>;

/** Optional `config` for a labels upload; defaults to the baseline's rules. */
export type PerformanceConfigInput = Partial<PerformanceConfig>;
