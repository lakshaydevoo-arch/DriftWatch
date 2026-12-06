/**
 * A model's runs over time, a page at a time: input-feature drift share per
 * run, one feature's drift statistic per run (by default the model's
 * prediction, so prediction drift over time is the default trend), and the
 * runs themselves. The page and feature are in the URL
 * (`?page=2&feature=age`). Both charts and the table cover exactly the same
 * runs: the feature history is paged like the run history (backend 4.6a).
 */

import { useCallback } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { useApi } from "../api/apiContext.ts";
import { isProblem, type Model, type Page, type Reference, type Run } from "../api/index.ts";
import { RunsTable } from "../components/RunsTable.tsx";
import { TrendChart } from "../components/TrendChart.tsx";
import { Empty, ErrorPanel, Loading } from "../components/status.tsx";
import { formatCount, formatMetric, formatShare } from "../lib/format.ts";
import { driftShareTrend, featureTrend, statisticName } from "../lib/trend.ts";
import { useResource } from "../lib/useResource.ts";
import { pageFromSearch } from "../lib/paging.ts";

export const RUN_HISTORY_PAGE_SIZE = 50;

export function RunHistoryPage() {
  const { modelId = "" } = useParams();
  const [search] = useSearchParams();
  const page = pageFromSearch(search.get("page"));
  const api = useApi();

  const loadModel = useCallback(
    (signal: AbortSignal) => api.getModel(modelId, { signal }),
    [api, modelId],
  );
  const loadRuns = useCallback(
    (signal: AbortSignal) =>
      api.listRuns(modelId, { page: page - 1, size: RUN_HISTORY_PAGE_SIZE }, { signal }),
    [api, modelId, page],
  );
  const loadReference = useCallback(
    async (signal: AbortSignal): Promise<Reference | null> => {
      try {
        return await api.getReference(modelId, { signal });
      } catch (error) {
        if (isProblem(error, "reference-not-found")) {
          return null;
        }
        throw error;
      }
    },
    [api, modelId],
  );
  const model = useResource(loadModel);
  const runs = useResource(loadRuns);
  const reference = useResource(loadReference);

  if (model.status === "loading") {
    return <Loading what="the model" />;
  }
  if (model.status === "error") {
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

  const modelPath = `/models/${encodeURIComponent(model.data.id)}`;
  return (
    <article aria-labelledby="history-heading">
      <p className="breadcrumb">
        <Link to="/">Models</Link> / <Link to={modelPath}>{model.data.name}</Link> /
      </p>
      <h1 id="history-heading">Run history</h1>

      {runs.status === "loading" && <Loading what="runs" />}
      {runs.status === "error" && (
        <ErrorPanel what="runs" error={runs.error} onRetry={runs.reload} />
      )}
      {runs.status === "success" && (
        <History
          model={model.data}
          runs={runs.data}
          page={page}
          reference={reference.status === "success" ? reference.data : null}
        />
      )}
    </article>
  );
}

function History({
  model,
  runs,
  page,
  reference,
}: {
  model: Model;
  runs: Page<Run>;
  page: number;
  reference: Reference | null;
}) {
  if (runs.totalItems === 0) {
    return (
      <Empty title="No runs yet.">
        <p>
          Submit a batch with <code>POST /api/v1/models/{"{id}"}/runs</code> to check it for drift.
        </p>
      </Empty>
    );
  }
  if (runs.items.length === 0) {
    return (
      <Empty title={`There is no page ${String(page)}.`}>
        <p>
          <Link to="?">Go to the newest runs</Link>
        </p>
      </Empty>
    );
  }
  return (
    <>
      <p className="muted">
        {formatCount(runs.items.length)} of {formatCount(runs.totalItems)} runs, oldest on the left.
        Hover a point for its run; the table below lists every run.
      </p>
      <section aria-labelledby="input-drift-heading">
        <h2 id="input-drift-heading">Input drift</h2>
        <TrendChart
          title="Share of input features that drifted"
          points={driftShareTrend(runs.items)}
          valueName="Drift share"
          format={formatShare}
          maxValue={1}
        />
      </section>
      {reference && <FeatureTrendSection model={model} reference={reference} page={page} />}
      <section aria-labelledby="runs-heading">
        <h2 id="runs-heading">Runs</h2>
        <RunsTable runs={runs.items} />
        <Pager page={page} totalPages={runs.totalPages} />
      </section>
    </>
  );
}

/** The features a trend can be shown for: the reference's monitored columns, prediction first. */
function trendFeatures(reference: Reference) {
  return reference.columns
    .filter((column) => column.monitored)
    .toSorted((a, b) => Number(b.role === "prediction") - Number(a.role === "prediction"));
}

/**
 * The feature in the URL, else the first monitored column: the prediction,
 * when the model has one, since `trendFeatures` puts it first.
 */
function chosenFeature(requested: string | null, reference: Reference) {
  return requested ?? trendFeatures(reference)[0]?.name ?? null;
}

function FeatureTrendSection({
  model,
  reference,
  page,
}: {
  model: Model;
  reference: Reference;
  page: number;
}) {
  const api = useApi();
  const [search, setSearch] = useSearchParams();
  const options = trendFeatures(reference);
  const requested = search.get("feature");
  const feature = chosenFeature(requested, reference);

  const modelId = model.id;
  const load = useCallback(
    (signal: AbortSignal) =>
      api.getFeatureHistory(
        modelId,
        feature ?? "",
        { page: page - 1, size: RUN_HISTORY_PAGE_SIZE },
        { signal },
      ),
    [api, modelId, feature, page],
  );
  const history = useResource(load);

  if (feature === null) {
    return null;
  }
  const choose = (name: string) => {
    const next = new URLSearchParams(search);
    next.set("feature", name);
    setSearch(next, { replace: true });
  };
  const isPrediction = feature === model.predictionColumn;

  return (
    <section aria-labelledby="feature-trend-heading">
      <div className="section-header">
        <h2 id="feature-trend-heading">{isPrediction ? "Prediction drift" : "Feature drift"}</h2>
        <label>
          Feature{" "}
          <select
            value={feature}
            onChange={(event) => {
              choose(event.target.value);
            }}
          >
            {!options.some((column) => column.name === feature) && (
              <option value={feature}>{feature}</option>
            )}
            {options.map((column) => (
              <option key={column.name} value={column.name}>
                {column.name}
                {column.role === "prediction" ? " (prediction)" : ""}
              </option>
            ))}
          </select>
        </label>
      </div>
      {history.status === "loading" && <Loading what={`the history of ${feature}`} />}
      {history.status === "error" && (
        <ErrorPanel
          what={`the history of ${feature}`}
          error={history.error}
          onRetry={history.reload}
        />
      )}
      {history.status === "success" &&
        (statisticName(history.data) === null ? (
          <Empty title={`No run on this page has drift statistics for ${feature}.`} />
        ) : (
          <TrendChart
            title={`${feature}: ${statisticName(history.data) ?? ""} per run`}
            points={featureTrend(history.data)}
            valueName={statisticName(history.data) ?? "Statistic"}
            format={formatMetric}
          />
        ))}
    </section>
  );
}

function Pager({ page, totalPages }: { page: number; totalPages: number }) {
  const [search] = useSearchParams();
  const to = (target: number) => {
    const next = new URLSearchParams(search);
    if (target === 1) {
      next.delete("page");
    } else {
      next.set("page", String(target));
    }
    const query = next.toString();
    return query ? `?${query}` : "?";
  };
  return (
    <nav className="pager" aria-label="Pages of runs">
      {page > 1 ? (
        <Link to={to(page - 1)}>Newer runs</Link>
      ) : (
        <span className="muted">Newer runs</span>
      )}
      <span>
        Page {page} of {totalPages}
      </span>
      {page < totalPages ? (
        <Link to={to(page + 1)}>Older runs</Link>
      ) : (
        <span className="muted">Older runs</span>
      )}
    </nav>
  );
}
