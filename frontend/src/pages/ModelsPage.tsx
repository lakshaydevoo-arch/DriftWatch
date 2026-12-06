/**
 * All registered models, a page at a time. The page number lives in the URL
 * (`?page=2`, counted from 1 for people; the API counts from 0), so a page
 * can be bookmarked and the browser's back button works.
 */

import { useCallback } from "react";
import { Link, useSearchParams } from "react-router";
import { useApi } from "../api/apiContext.ts";
import type { Model, Page } from "../api/index.ts";
import { OptionalColumn } from "../components/OptionalColumn.tsx";
import { Empty, ErrorPanel, Loading } from "../components/status.tsx";
import { formatCount, formatInstant, taskTypeLabel } from "../lib/format.ts";
import { useResource } from "../lib/useResource.ts";

export const MODELS_PAGE_SIZE = 20;

/** `?page=` as a 1-based page number; anything that is not a positive integer is page 1. */
function pageFromSearch(value: string | null): number {
  if (value === null || !/^\d+$/.test(value)) {
    return 1;
  }
  const page = Number(value);
  return page >= 1 ? page : 1;
}

export function ModelsPage() {
  const api = useApi();
  const [search] = useSearchParams();
  const page = pageFromSearch(search.get("page"));

  const load = useCallback(
    (signal: AbortSignal) => api.listModels({ page: page - 1, size: MODELS_PAGE_SIZE }, { signal }),
    [api, page],
  );
  const models = useResource(load);

  return (
    <section aria-labelledby="models-heading">
      <h1 id="models-heading">Models</h1>
      {models.status === "loading" && <Loading what="models" />}
      {models.status === "error" && (
        <ErrorPanel what="models" error={models.error} onRetry={models.reload} />
      )}
      {models.status === "success" && <ModelList result={models.data} page={page} />}
    </section>
  );
}

function ModelList({ result, page }: { result: Page<Model>; page: number }) {
  if (result.totalItems === 0) {
    return (
      <Empty title="No models yet.">
        <p>
          Register one with <code>POST /api/v1/models</code>; it will appear here. See the project
          README for an example.
        </p>
      </Empty>
    );
  }
  if (result.items.length === 0) {
    return (
      <Empty title={`There is no page ${String(page)}.`}>
        <p>
          <Link to="/">Go to the first page</Link>
        </p>
      </Empty>
    );
  }

  return (
    <>
      <table className="data-table">
        <thead>
          <tr>
            <th scope="col">Name</th>
            <th scope="col">Task</th>
            <th scope="col">Prediction column</th>
            <th scope="col">Target column</th>
            <th scope="col">Record id column</th>
            <th scope="col">Created</th>
          </tr>
        </thead>
        <tbody>
          {result.items.map((model) => (
            <tr key={model.id}>
              <td>
                <Link to={`/models/${encodeURIComponent(model.id)}`}>{model.name}</Link>
              </td>
              <td>{taskTypeLabel(model.taskType)}</td>
              <td>
                <OptionalColumn name={model.predictionColumn} />
              </td>
              <td>
                <OptionalColumn name={model.targetColumn} />
              </td>
              <td>
                <OptionalColumn name={model.recordIdColumn} />
              </td>
              <td>
                <time dateTime={model.createdAt}>{formatInstant(model.createdAt)}</time>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <Pager page={page} totalPages={result.totalPages} totalItems={result.totalItems} />
    </>
  );
}

function Pager({
  page,
  totalPages,
  totalItems,
}: {
  page: number;
  totalPages: number;
  totalItems: number;
}) {
  const noun = totalItems === 1 ? "model" : "models";
  return (
    <nav className="pager" aria-label="Pages of models">
      {page > 1 ? (
        <Link to={page === 2 ? "/" : `/?page=${String(page - 1)}`}>Previous</Link>
      ) : (
        <span className="muted">Previous</span>
      )}
      <span>
        Page {page} of {totalPages} · {formatCount(totalItems)} {noun}
      </span>
      {page < totalPages ? (
        <Link to={`/?page=${String(page + 1)}`}>Next</Link>
      ) : (
        <span className="muted">Next</span>
      )}
    </nav>
  );
}
