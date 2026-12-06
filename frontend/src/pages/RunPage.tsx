/**
 * One monitoring run: its status (polled while it is pending or running),
 * what it found for the input features and, separately, for the model's
 * prediction, any warnings, and the per-feature results. A failed run shows
 * the problem kind and message instead.
 */

import { useCallback } from "react";
import { Link, useParams } from "react-router";
import { useApi } from "../api/apiContext.ts";
import {
  isProblem,
  problemKind,
  type JsonValue,
  type Run,
  type RunResult,
  type ValidationIssue,
} from "../api/index.ts";
import { Empty, ErrorPanel, Loading } from "../components/status.tsx";
import {
  formatBytes,
  formatCount,
  formatDuration,
  formatInstant,
  formatShare,
  humanize,
  runStatusLabel,
} from "../lib/format.ts";
import { useResource, type Poll } from "../lib/useResource.ts";
import { FeatureResultsSection } from "./FeatureResultsSection.tsx";

export const RUN_POLL_INTERVAL_MS = 2000;

const POLL_WHILE_IN_PROGRESS: Poll<Run> = {
  while: (run) => run.status === "PENDING" || run.status === "RUNNING",
  intervalMs: RUN_POLL_INTERVAL_MS,
};

export function RunPage() {
  const { runId = "" } = useParams();
  const api = useApi();

  const loadRun = useCallback((signal: AbortSignal) => api.getRun(runId, { signal }), [api, runId]);
  const run = useResource(loadRun, POLL_WHILE_IN_PROGRESS);

  if (run.status === "loading") {
    return <Loading what="the run" />;
  }
  if (run.status === "error") {
    if (isProblem(run.error, "run-not-found") || isProblem(run.error, "invalid-parameter")) {
      return (
        <Empty title="There is no run with this id.">
          <p>
            <Link to="/">Back to all models</Link>
          </p>
        </Empty>
      );
    }
    return <ErrorPanel what="the run" error={run.error} onRetry={run.reload} />;
  }
  return <RunDetails run={run.data} />;
}

function RunDetails({ run }: { run: Run }) {
  return (
    <article aria-labelledby="run-heading">
      <ModelBreadcrumb modelId={run.modelId} />
      <h1 id="run-heading">
        Run of {run.currentDataset.originalFilename ?? "an unnamed file"}{" "}
        <span className={`badge badge-${run.status.toLowerCase()}`}>
          {runStatusLabel(run.status)}
        </span>
      </h1>

      <dl className="facts">
        <dt>Submitted</dt>
        <dd>
          <time dateTime={run.createdAt}>{formatInstant(run.createdAt)}</time>
        </dd>
        {run.startedAt !== null && run.finishedAt !== null && (
          <>
            <dt>Took</dt>
            <dd>{formatDuration(run.startedAt, run.finishedAt)}</dd>
          </>
        )}
        <dt>File size</dt>
        <dd>{formatBytes(run.currentDataset.byteSize)}</dd>
        {run.result && (
          <>
            <dt>Rows</dt>
            <dd>{formatCount(run.result.rowCount)}</dd>
            <dt>Engine version</dt>
            <dd>{run.result.engineVersion}</dd>
          </>
        )}
      </dl>

      {(run.status === "PENDING" || run.status === "RUNNING") && (
        <p className="state" role="status">
          {run.status === "PENDING" ? "Waiting to start." : "Checking for drift."} This page updates
          by itself.
        </p>
      )}
      {run.status === "FAILED" && <RunFailure run={run} />}
      {run.result && (
        <>
          <RunSummary result={run.result} />
          <FeatureResultsSection runId={run.id} />
        </>
      )}
    </article>
  );
}

/** "Models / <model name> /", falling back to a plain link if the model cannot be loaded. */
function ModelBreadcrumb({ modelId }: { modelId: string }) {
  const api = useApi();
  const loadModel = useCallback(
    (signal: AbortSignal) => api.getModel(modelId, { signal }),
    [api, modelId],
  );
  const model = useResource(loadModel);
  return (
    <p className="breadcrumb">
      <Link to="/">Models</Link> /{" "}
      <Link to={`/models/${encodeURIComponent(modelId)}`}>
        {model.status === "success" ? model.data.name : "Model"}
      </Link>{" "}
      /
    </p>
  );
}

function RunFailure({ run }: { run: Run }) {
  const error = run.error;
  const issues = error ? validationIssues(error.details) : [];
  return (
    <section aria-labelledby="failure-heading" className="state state-error">
      <h2 id="failure-heading">The run failed</h2>
      {error ? (
        <>
          <p>
            Problem: <code>{problemKind(error.type)}</code>
          </p>
          <p>{error.message ?? "No message was recorded."}</p>
          {issues.length > 0 && <IssueList issues={issues} label="What was wrong" />}
        </>
      ) : (
        <p>No error was recorded.</p>
      )}
    </section>
  );
}

/** A failed run's `details` when they are validation issues (e.g. `schema-mismatch`). */
function validationIssues(details: JsonValue): ValidationIssue[] {
  if (!Array.isArray(details)) {
    return [];
  }
  return details.flatMap((item) =>
    item !== null &&
    typeof item === "object" &&
    !Array.isArray(item) &&
    typeof item["message"] === "string" &&
    (item["severity"] === "error" || item["severity"] === "warning")
      ? [item as unknown as ValidationIssue]
      : [],
  );
}

function IssueList({ issues, label }: { issues: ValidationIssue[]; label: string }) {
  return (
    <ul className="issues" aria-label={label}>
      {issues.map((issue, index) => (
        <li key={index} className={`issue issue-${issue.severity}`}>
          {humanize(issue.severity)}: {issue.message}
        </li>
      ))}
    </ul>
  );
}

function RunSummary({ result }: { result: RunResult }) {
  const { summary, config } = result;
  return (
    <section aria-labelledby="summary-heading">
      <h2 id="summary-heading">Summary</h2>
      <div className="summary-cards">
        <div className="summary-card">
          <h3>Input features</h3>
          <p className="summary-verdict">
            <Verdict
              value={summary.dataset_drift}
              yes="Dataset drift"
              no="No dataset drift"
              none="Not determined"
            />
          </p>
          {summary.n_evaluated === 0 ? (
            <p>No input feature had enough data to evaluate.</p>
          ) : (
            <p>
              {summary.n_drifted} of {summary.n_evaluated} evaluated features drifted
              {summary.drift_share === null ? "" : ` (${formatShare(summary.drift_share)})`}. The
              dataset counts as drifted from {formatShare(config.dataset_drift_share)}.
            </p>
          )}
          {summary.n_insufficient_data > 0 && (
            <p>
              {summary.n_insufficient_data} of {summary.n_features} had too little data to evaluate
              (fewer than {config.min_valid_count} valid values).
            </p>
          )}
          {summary.n_with_quality_flags > 0 && (
            <p>{summary.n_with_quality_flags} have data-quality flags.</p>
          )}
        </div>
        <div className="summary-card">
          <h3>Prediction</h3>
          <p className="summary-verdict">
            <Verdict
              value={summary.prediction_drift}
              yes="Prediction drift"
              no="No prediction drift"
              none="Not determined"
            />
          </p>
          <p>
            {summary.prediction_drift === null
              ? "The model has no prediction column, or it had too little data."
              : "Whether the distribution of the model's own outputs moved. Counted separately from the input features."}
          </p>
        </div>
      </div>

      {(result.issues.length > 0 || result.warnings.length > 0) && (
        <>
          <h3>Warnings</h3>
          {result.issues.length > 0 && (
            <IssueList issues={result.issues} label="Issues found in the batch" />
          )}
          {result.warnings.length > 0 && (
            <ul className="issues" aria-label="Engine warnings">
              {result.warnings.map((warning, index) => (
                <li key={index}>{warning}</li>
              ))}
            </ul>
          )}
        </>
      )}
    </section>
  );
}

function Verdict({
  value,
  yes,
  no,
  none,
}: {
  value: boolean | null;
  yes: string;
  no: string;
  none: string;
}) {
  if (value === null) {
    return <span className="muted">{none}</span>;
  }
  return value ? <strong className="flag">{yes}</strong> : <>{no}</>;
}
