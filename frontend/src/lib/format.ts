/** Display text for API values. Pure functions, so pages stay simple. */

import type {
  ExclusionReason,
  LogicalType,
  QualityFlag,
  RunStatus,
  TaskType,
} from "../api/index.ts";

const TASK_TYPES: Record<TaskType, string> = {
  BINARY_CLASSIFICATION: "Binary classification",
  MULTICLASS_CLASSIFICATION: "Multiclass classification",
  REGRESSION: "Regression",
};

export function taskTypeLabel(taskType: TaskType): string {
  return TASK_TYPES[taskType];
}

const EXCLUSIONS: Record<ExclusionReason, string> = {
  all_missing: "all values missing",
  datetime_not_supported: "datetime columns are not monitored yet",
  likely_identifier: "looks like an identifier",
  user_excluded: "excluded on registration",
  target_column: "target column",
  record_id: "record id column",
};

export function exclusionLabel(reason: ExclusionReason): string {
  return EXCLUSIONS[reason];
}

const LOGICAL_TYPES: Record<LogicalType, string> = {
  numeric: "Numeric",
  categorical: "Categorical",
  boolean: "Boolean",
  datetime: "Datetime",
  unknown: "Unknown",
};

export function logicalTypeLabel(type: LogicalType): string {
  return LOGICAL_TYPES[type];
}

const RUN_STATUSES: Record<RunStatus, string> = {
  PENDING: "Pending",
  RUNNING: "Running",
  SUCCEEDED: "Succeeded",
  FAILED: "Failed",
};

export function runStatusLabel(status: RunStatus): string {
  return RUN_STATUSES[status];
}

/** `record_id` -> `Record id`. */
export function humanize(value: string): string {
  const spaced = value.replaceAll("_", " ");
  return spaced.charAt(0).toUpperCase() + spaced.slice(1);
}

const dateTime = new Intl.DateTimeFormat(undefined, { dateStyle: "medium", timeStyle: "short" });

/** An ISO instant in the viewer's locale and time zone. */
export function formatInstant(instant: string): string {
  return dateTime.format(new Date(instant));
}

const integer = new Intl.NumberFormat(undefined, { maximumFractionDigits: 0 });

export function formatCount(value: number): string {
  return integer.format(value);
}

const UNITS = ["B", "KB", "MB", "GB", "TB"] as const;

/** Bytes in powers of 1024, one decimal above 1 KB: `52315` -> `51.1 KB`. */
export function formatBytes(bytes: number): string {
  let value = bytes;
  let unit = 0;
  while (value >= 1024 && unit < UNITS.length - 1) {
    value /= 1024;
    unit += 1;
  }
  return unit === 0 ? `${String(bytes)} B` : `${value.toFixed(1)} ${UNITS[unit] ?? ""}`;
}

/** A metric value with three significant decimals; `null` (undefined for the data) as a dash. */
export function formatMetric(value: number | null): string {
  return value === null ? "—" : value.toFixed(3);
}

/** A share in [0, 1] as a percentage: `0.25` -> `25%`. */
export function formatShare(value: number): string {
  return `${String(Math.round(value * 1000) / 10)}%`;
}

const FLAGS: Record<QualityFlag, string> = {
  schema_violation: "Invalid values",
  missing_rate_change: "Missing rate changed",
  constant_in_reference: "Constant in reference",
  unseen_categories: "Unseen categories",
};

export function flagLabel(flag: QualityFlag): string {
  return FLAGS[flag];
}

/** How long between two instants: `850 ms`, `12.4 s`, `3 min 5 s`. */
export function formatDuration(from: string, to: string): string {
  const ms = Math.max(0, new Date(to).getTime() - new Date(from).getTime());
  if (ms < 1000) {
    return `${String(ms)} ms`;
  }
  if (ms < 60_000) {
    return `${(ms / 1000).toFixed(1)} s`;
  }
  const seconds = Math.round(ms / 1000);
  return `${String(Math.floor(seconds / 60))} min ${String(seconds % 60)} s`;
}
