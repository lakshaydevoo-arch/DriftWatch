/** Runs as table rows: status, time (linking to the run), file, and what each run found. */

import { Link } from "react-router";
import type { Run } from "../api/index.ts";
import { formatCount, formatInstant, runStatusLabel } from "../lib/format.ts";

export function RunsTable({ runs }: { runs: Run[] }) {
  return (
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
        {runs.map((run) => (
          <RunRow key={run.id} run={run} />
        ))}
      </tbody>
    </table>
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
