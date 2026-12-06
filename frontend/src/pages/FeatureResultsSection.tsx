/**
 * Per-feature results of a succeeded run, from `GET /api/v1/runs/{id}/features`.
 * The model's prediction is shown in its own table, apart from the input
 * features. "Only drifted" is kept in the URL (`?drifted=true`) and filtered
 * by the backend.
 */

import { useCallback, useId, useState } from "react";
import { useSearchParams } from "react-router";
import { useApi } from "../api/apiContext.ts";
import type { FeatureResult, FeatureResults } from "../api/index.ts";
import { DistributionChart } from "../components/DistributionChart.tsx";
import { Empty, ErrorPanel, Loading } from "../components/status.tsx";
import { categoricalBuckets, hasBinEdges, numericBuckets } from "../lib/distribution.ts";
import { flagLabel, formatMetric, formatShare, logicalTypeLabel } from "../lib/format.ts";
import { useResource } from "../lib/useResource.ts";

export function FeatureResultsSection({ runId }: { runId: string }) {
  const api = useApi();
  const [search, setSearch] = useSearchParams();
  const driftedOnly = search.get("drifted") === "true";

  const load = useCallback(
    (signal: AbortSignal) =>
      api.getRunFeatures(runId, driftedOnly ? { drifted: true } : {}, { signal }),
    [api, runId, driftedOnly],
  );
  const results = useResource(load);

  const toggle = (checked: boolean) => {
    setSearch(checked ? { drifted: "true" } : {}, { replace: true });
  };

  return (
    <section aria-labelledby="features-heading">
      <div className="section-header">
        <h2 id="features-heading">Features</h2>
        <label>
          <input
            type="checkbox"
            checked={driftedOnly}
            onChange={(event) => {
              toggle(event.target.checked);
            }}
          />{" "}
          Only drifted
        </label>
      </div>
      {results.status === "loading" && <Loading what="feature results" />}
      {results.status === "error" && (
        <ErrorPanel what="feature results" error={results.error} onRetry={results.reload} />
      )}
      {results.status === "success" && (
        <FeatureTables results={results.data} driftedOnly={driftedOnly} />
      )}
    </section>
  );
}

function FeatureTables({
  results,
  driftedOnly,
}: {
  results: FeatureResults;
  driftedOnly: boolean;
}) {
  const prediction = results.features.filter((feature) => feature.role === "prediction");
  const inputs = results.features.filter((feature) => feature.role !== "prediction");

  if (results.features.length === 0) {
    return (
      <Empty title={driftedOnly ? "No feature drifted." : "This run has no monitored features."} />
    );
  }
  return (
    <>
      <p className="muted">
        {driftedOnly
          ? `${String(results.returnedFeatures)} of ${String(results.totalFeatures)} monitored columns drifted.`
          : `${String(results.totalFeatures)} monitored columns.`}{" "}
        A column drifts when its statistic exceeds the effective threshold: the configured
        threshold, raised to the noise floor when the sample is small.
      </p>
      {prediction.length > 0 && <FeatureTable caption="Prediction" features={prediction} />}
      {inputs.length > 0 && <FeatureTable caption="Input features" features={inputs} />}
    </>
  );
}

function FeatureTable({ caption, features }: { caption: string; features: FeatureResult[] }) {
  return (
    <table className="data-table">
      <caption>{caption}</caption>
      <thead>
        <tr>
          <th scope="col">Column</th>
          <th scope="col">Type</th>
          <th scope="col">Result</th>
          <th scope="col">Statistic</th>
          <th scope="col" className="numeric">
            Value
          </th>
          <th scope="col" className="numeric">
            Effective threshold
          </th>
          <th scope="col" className="numeric">
            Noise floor
          </th>
          <th scope="col">Missing (reference → current)</th>
          <th scope="col">Flags</th>
          <th scope="col">
            <span className="visually-hidden">Distribution</span>
          </th>
        </tr>
      </thead>
      <tbody>
        {features.map((feature) => (
          <FeatureRow key={feature.name} feature={feature} />
        ))}
      </tbody>
    </table>
  );
}

function FeatureRow({ feature }: { feature: FeatureResult }) {
  const { drift } = feature;
  const statistic =
    drift === null
      ? null
      : drift.kind === "numeric"
        ? { name: "PSI", value: drift.psi }
        : { name: "Jensen–Shannon distance", value: drift.js_distance };
  const raised = drift !== null && drift.effective_threshold > drift.threshold;
  const [open, setOpen] = useState(false);
  const chartId = useId();

  return (
    <>
      <tr>
        <th scope="row">
          <code>{feature.name}</code>
        </th>
        <td>{logicalTypeLabel(feature.logical_type)}</td>
        <td>
          {feature.status === "insufficient_data" ? (
            <span className="muted">
              Too little data ({feature.valid_count_current} valid values)
            </span>
          ) : feature.drift_detected ? (
            <strong className="flag">Drifted</strong>
          ) : (
            "No drift"
          )}
        </td>
        <td>{statistic?.name ?? <span className="muted">—</span>}</td>
        <td className="numeric">{statistic ? formatMetric(statistic.value) : "—"}</td>
        <td className="numeric">
          {drift === null ? (
            "—"
          ) : (
            <>
              {formatMetric(drift.effective_threshold)}
              {raised && (
                <span className="muted" title={`Configured: ${formatMetric(drift.threshold)}`}>
                  {" "}
                  (raised from {formatMetric(drift.threshold)})
                </span>
              )}
            </>
          )}
        </td>
        <td className="numeric">{drift === null ? "—" : formatMetric(drift.noise_floor)}</td>
        <td>
          {formatShare(feature.missing_rate_reference)} →{" "}
          {feature.missing_rate_current === null ? "—" : formatShare(feature.missing_rate_current)}
        </td>
        <td>
          <Flags feature={feature} />
        </td>
        <td>
          {drift !== null && (
            <button
              type="button"
              aria-expanded={open}
              aria-controls={chartId}
              aria-label={`${open ? "Hide" : "Show"} the distribution of ${feature.name}`}
              onClick={() => {
                setOpen(!open);
              }}
            >
              {open ? "Hide chart" : "Chart"}
            </button>
          )}
        </td>
      </tr>
      {drift !== null && open && (
        <tr id={chartId} className="chart-row">
          <td colSpan={10}>
            {drift.kind === "numeric" ? (
              <>
                <DistributionChart
                  title={`${feature.name}: share of rows per reference quantile bin`}
                  buckets={numericBuckets(drift)}
                />
                {!hasBinEdges(drift) && (
                  <p className="muted chart-note">
                    This run was checked before bin ranges were recorded, so bins are numbered.
                  </p>
                )}
              </>
            ) : (
              <DistributionChart
                title={`${feature.name}: share of rows per category`}
                buckets={categoricalBuckets(drift)}
              />
            )}
          </td>
        </tr>
      )}
    </>
  );
}

function Flags({ feature }: { feature: FeatureResult }) {
  const notes: string[] = feature.flags.map((flag) => {
    if (
      flag === "unseen_categories" &&
      feature.drift?.kind === "categorical" &&
      feature.drift.n_unseen_categories > 0
    ) {
      const { unseen_categories: listed, n_unseen_categories: count } = feature.drift;
      const shown = listed.join(", ") + (count > listed.length ? ", …" : "");
      return `${flagLabel(flag)} (${String(count)}: ${shown})`;
    }
    if (flag === "schema_violation" && feature.invalid_rate_current !== null) {
      return `${flagLabel(flag)} (${formatShare(feature.invalid_rate_current)})`;
    }
    return flagLabel(flag);
  });
  if (feature.drift?.kind === "categorical") {
    notes.push(...feature.drift.warnings);
  }
  if (notes.length === 0) {
    return <span className="muted">—</span>;
  }
  return (
    <ul className="flags">
      {notes.map((note, index) => (
        <li key={index}>{note}</li>
      ))}
    </ul>
  );
}
