/**
 * One model: its configured columns, its current reference (the schema the
 * engine inferred, each column's role, what is excluded from monitoring and
 * why, the performance baseline) and its most recent runs.
 *
 * The three parts load in parallel and fail independently, so a slow or
 * failed runs list does not hide the reference.
 */

import { useCallback } from "react";
import { Link, useParams } from "react-router";
import { useApi } from "../api/apiContext.ts";
import {
  isProblem,
  type Model,
  type Page,
  type PerformanceBaseline,
  type Reference,
  type Run,
} from "../api/index.ts";
import { OptionalColumn } from "../components/OptionalColumn.tsx";
import { Empty, ErrorPanel, Loading } from "../components/status.tsx";
import {
  exclusionLabel,
  formatBytes,
  formatCount,
  formatInstant,
  formatMetric,
  humanize,
  logicalTypeLabel,
  runStatusLabel,
  taskTypeLabel,
} from "../lib/format.ts";
import { useResource } from "../lib/useResource.ts";

export const RECENT_RUNS = 10;

export function ModelDetailPage() {
  const { modelId = "" } = useParams();
  const api = useApi();

  const loadModel = useCallback(
    (signal: AbortSignal) => api.getModel(modelId, { signal }),
    [api, modelId],
  );
  const loadReference = useCallback(
    async (signal: AbortSignal): Promise<Reference | null> => {
      try {
        return await api.getReference(modelId, { signal });
      } catch (error) {
        // No reference yet is a normal state of a new model, not a failure.
        if (isProblem(error, "reference-not-found")) {
          return null;
        }
        throw error;
      }
    },
    [api, modelId],
  );
  const loadRuns = useCallback(
    (signal: AbortSignal) => api.listRuns(modelId, { page: 0, size: RECENT_RUNS }, { signal }),
    [api, modelId],
  );

  const model = useResource(loadModel);
  const reference = useResource(loadReference);
  const runs = useResource(loadRuns);

  if (model.status === "loading") {
    return <Loading what="the model" />;
  }
  if (model.status === "error") {
    // A malformed id in the URL is rejected as `invalid-parameter`; for the
    // reader it is the same as an id that matches no model.
    if (isProblem(model.error, "model-not-found") || isProblem(model.error, "invalid-parameter")) {
      return (
        <Empty title="There is no model with this id.">
          <p>
            <Link to="/">Back to all models</Link>
          </p>
        </Empty>
      );
    }
    return <ErrorPanel what="the model" error={model.error} onRetry={model.reload} />;
  }

  return (
    <article aria-labelledby="model-heading">
      <p className="breadcrumb">
        <Link to="/">Models</Link> /
      </p>
      <h1 id="model-heading">{model.data.name}</h1>
      <ModelSummary model={model.data} />

      <section aria-labelledby="reference-heading">
        <h2 id="reference-heading">Reference data</h2>
        {reference.status === "loading" && <Loading what="the reference" />}
        {reference.status === "error" && (
          <ErrorPanel what="the reference" error={reference.error} onRetry={reference.reload} />
        )}
        {reference.status === "success" &&
          (reference.data === null ? (
            <Empty title="No reference data yet.">
              <p>
                Upload it with <code>POST /api/v1/models/{"{id}"}/reference</code>. Runs compare new
                data against it.
              </p>
            </Empty>
          ) : (
            <ReferenceDetails reference={reference.data} />
          ))}
      </section>

      <section aria-labelledby="runs-heading">
        <div className="section-header">
          <h2 id="runs-heading">Recent runs</h2>
          {runs.status !== "loading" && (
            <button type="button" onClick={runs.reload}>
              Refresh
            </button>
          )}
        </div>
        {runs.status === "loading" && <Loading what="runs" />}
        {runs.status === "error" && (
          <ErrorPanel what="runs" error={runs.error} onRetry={runs.reload} />
        )}
        {runs.status === "success" && <RecentRuns runs={runs.data} />}
      </section>
    </article>
  );
}

function ModelSummary({ model }: { model: Model }) {
  return (
    <dl className="facts">
      <dt>Task</dt>
      <dd>{taskTypeLabel(model.taskType)}</dd>
      <dt>Prediction column</dt>
      <dd>
        <OptionalColumn name={model.predictionColumn} />
      </dd>
      <dt>Target column</dt>
      <dd>
        <OptionalColumn name={model.targetColumn} />
      </dd>
      <dt>Record id column</dt>
      <dd>
        <OptionalColumn name={model.recordIdColumn} />
      </dd>
      <dt>Created</dt>
      <dd>
        <time dateTime={model.createdAt}>{formatInstant(model.createdAt)}</time>
      </dd>
    </dl>
  );
}

function ReferenceDetails({ reference }: { reference: Reference }) {
  const monitored = reference.columns.filter((column) => column.monitored).length;
  return (
    <>
      <dl className="facts">
        <dt>File</dt>
        <dd>{reference.dataset.originalFilename ?? <span className="muted">unnamed</span>}</dd>
        <dt>Size</dt>
        <dd>{formatBytes(reference.dataset.byteSize)}</dd>
        <dt>Rows</dt>
        <dd>{formatCount(reference.rowCount)}</dd>
        <dt>Registered</dt>
        <dd>
          <time dateTime={reference.createdAt}>{formatInstant(reference.createdAt)}</time>
        </dd>
        <dt>Engine version</dt>
        <dd>{reference.engineVersion}</dd>
      </dl>

      {reference.issues.length > 0 && (
        <ul className="issues" aria-label="Issues found in the reference">
          {reference.issues.map((issue, index) => (
            <li key={index} className={`issue issue-${issue.severity}`}>
              {humanize(issue.severity)}: {issue.message}
            </li>
          ))}
        </ul>
      )}

      <h3>Columns</h3>
      <p className="muted">
        {monitored} of {reference.columns.length} columns are monitored for drift.
      </p>
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Column</th>
            <th scope="col">Inferred type</th>
            <th scope="col">Role</th>
            <th scope="col">Monitored</th>
          </tr>
        </thead>
        <tbody>
          {reference.columns.map((column) => (
            <tr key={column.name}>
              <td>
                <code>{column.name}</code>
              </td>
              <td>{logicalTypeLabel(column.logicalType)}</td>
              <td>{humanize(column.role)}</td>
              <td>
                {column.monitored
                  ? "Yes"
                  : `No: ${column.excludedReason === null ? "excluded" : exclusionLabel(column.excludedReason)}`}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Performance baseline</h3>
      <Baseline baseline={reference.performanceBaseline} />
    </>
  );
}

function Baseline({ baseline }: { baseline: PerformanceBaseline | null }) {
  if (baseline === null) {
    return (
      <p className="muted">
        None: the reference has no prediction and target columns to score the model on.
      </p>
    );
  }
  const { metrics } = baseline;
  if (metrics.status !== "evaluated") {
    return (
      <p className="muted">Not available{metrics.reason === null ? "." : `: ${metrics.reason}`}</p>
    );
  }
  return (
    <>
      <p className="muted">
        The model's performance on its own reference data, over {formatCount(metrics.n_evaluated)}{" "}
        rows
        {metrics.positive_label === null ? "" : `, positive class "${metrics.positive_label}"`}.
        Later label uploads are compared against it.
      </p>
      <table className="data-table data-table-compact">
        <thead>
          <tr>
            <th scope="col">Metric</th>
            <th scope="col">Value</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(metrics.metrics).map(([name, value]) => (
            <tr key={name}>
              <td>{name}</td>
              <td className="numeric">{formatMetric(value)}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </>
  );
}

function RecentRuns({ runs }: { runs: Page<Run> }) {
  if (runs.totalItems === 0) {
    return (
      <Empty title="No runs yet.">
        <p>
          Submit a batch with <code>POST /api/v1/models/{"{id}"}/runs</code> to check it for drift.
        </p>
      </Empty>
    );
  }
  return (
    <>
      <p className="muted">
        {runs.totalItems > runs.items.length
          ? `The ${String(runs.items.length)} most recent of ${formatCount(runs.totalItems)} runs.`
          : `${formatCount(runs.totalItems)} ${runs.totalItems === 1 ? "run" : "runs"}.`}
      </p>
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Status</th>
            <th scope="col">Submitted</th>
            <th scope="col">File</th>
            <th scope="col">Rows</th>
            <th scope="col">Drifted features</th>
            <th scope="col">Dataset drift</th>
            <th scope="col">Prediction drift</th>
          </tr>
        </thead>
        <tbody>
          {runs.items.map((run) => (
            <RunRow key={run.id} run={run} />
          ))}
        </tbody>
      </table>
    </>
  );
}

function RunRow({ run }: { run: Run }) {
  const head = (
    <>
      <td>
        <span className={`badge badge-${run.status.toLowerCase()}`}>
          {runStatusLabel(run.status)}
        </span>
      </td>
      <td>
        <Link to={`/runs/${encodeURIComponent(run.id)}`}>
          <time dateTime={run.createdAt}>{formatInstant(run.createdAt)}</time>
        </Link>
      </td>
      <td>{run.currentDataset.originalFilename ?? <span className="muted">unnamed</span>}</td>
    </>
  );

  if (run.status === "FAILED") {
    return (
      <tr>
        {head}
        <td colSpan={4}>{run.error?.message ?? "The run failed without a message."}</td>
      </tr>
    );
  }
  if (run.result === null) {
    return (
      <tr>
        {head}
        <td colSpan={4} className="muted">
          In progress
        </td>
      </tr>
    );
  }
  const { summary, rowCount } = run.result;
  return (
    <tr>
      {head}
      <td className="numeric">{formatCount(rowCount)}</td>
      <td className="numeric">
        {summary.n_drifted} of {summary.n_evaluated}
      </td>
      <td>
        <YesNo value={summary.dataset_drift} />
      </td>
      <td>
        <YesNo value={summary.prediction_drift} />
      </td>
    </tr>
  );
}

/** `null` means "not determined" (no data, or no prediction column), shown as a dash. */
function YesNo({ value }: { value: boolean | null }) {
  if (value === null) {
    return <span className="muted">—</span>;
  }
  return value ? <strong className="flag">Yes</strong> : <>No</>;
}
