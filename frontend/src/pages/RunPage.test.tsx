import { act, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type {
  CategoricalDrift,
  FeatureResult,
  FeatureResults,
  Model,
  NumericDrift,
  Run,
} from "../api/index.ts";
import { formatDuration, formatShare } from "../lib/format.ts";
import { fixtureBody, json, renderApp, type Answer } from "../test/renderApp.tsx";
import { RUN_POLL_INTERVAL_MS } from "./RunPage.tsx";

// Ids, names and times come from the recordings, so re-recording does not break the tests.
const SUCCEEDED = fixtureBody("run-succeeded") as Run;
const RUN_ID = SUCCEEDED.id;
const FAILED_ID = (fixtureBody("run-failed") as Run).id;
const MODEL_ID = SUCCEEDED.modelId;
const MODEL_NAME = (fixtureBody("model") as Model).name;
const RUN = `/api/v1/runs/${RUN_ID}`;
const FEATURES = `${RUN}/features`;
const DRIFTED = `${FEATURES}?drifted=true`;
const MODEL = `/api/v1/models/${MODEL_ID}`;

type Answers = Record<string, Answer | (() => Promise<Response>)>;

function show(answers: Answers = {}, path = `/runs/${RUN_ID}`) {
  return renderApp(path, {
    [RUN]: "run-succeeded",
    [FEATURES]: "run-features",
    [DRIFTED]: "run-features-drifted",
    [MODEL]: "model",
    ...answers,
  });
}

function table(caption: string): HTMLElement {
  return screen.getByRole("table", { name: caption });
}

function row(container: HTMLElement, column: string) {
  return within(
    within(container).getByRole("rowheader", { name: column }).closest("tr") as HTMLElement,
  );
}

function card(heading: string): HTMLElement {
  return screen.getByRole("heading", { name: heading }).closest(".summary-card") as HTMLElement;
}

function features(): FeatureResults {
  return fixtureBody("run-features") as FeatureResults;
}

function feature(results: FeatureResults, name: string): FeatureResult {
  const found = results.features.find((item) => item.name === name);
  expect(found).toBeDefined();
  return found as FeatureResult;
}

describe("run page", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows the run, its model and the summary, input drift apart from prediction drift", async () => {
    show();

    expect(await screen.findByRole("heading", { level: 1 })).toHaveTextContent(
      "Run of 2026-12-01.csv Succeeded",
    );
    expect(await screen.findByRole("link", { name: MODEL_NAME })).toHaveAttribute(
      "href",
      `/models/${MODEL_ID}`,
    );
    expect(screen.getByText("800")).toBeInTheDocument();
    expect(
      screen.getByText(formatDuration(SUCCEEDED.startedAt ?? "", SUCCEEDED.finishedAt ?? "")),
    ).toBeInTheDocument();

    const inputs = card("Input features");
    expect(inputs).toHaveTextContent("Dataset drift");
    expect(inputs).toHaveTextContent("1 of 2 evaluated features drifted (50%)");
    expect(inputs).toHaveTextContent("counts as drifted from 50%");
    const prediction = card("Prediction");
    expect(prediction).toHaveTextContent("Prediction drift");
    expect(prediction).toHaveTextContent("Counted separately from the input features");
  });

  it("lists each feature's statistic, thresholds and missing rates, prediction in its own table", async () => {
    const backend = show();
    await screen.findByRole("table", { name: "Input features" });

    const age = row(table("Input features"), "age");
    expect(age.getByText("Drifted")).toBeInTheDocument();
    expect(age.getByText("PSI")).toBeInTheDocument();
    expect(age.getByText("0.917")).toBeInTheDocument();
    expect(age.getByText("0.200")).toBeInTheDocument();
    expect(age.getByText("0.038")).toBeInTheDocument();
    expect(age.getByText("0% → 0%")).toBeInTheDocument();

    const region = row(table("Input features"), "region");
    expect(region.getByText("No drift")).toBeInTheDocument();
    expect(region.getByText("Jensen–Shannon distance")).toBeInTheDocument();
    expect(region.getByText("0.013")).toBeInTheDocument();

    const score = row(table("Prediction"), "score");
    expect(score.getByText("Drifted")).toBeInTheDocument();
    expect(within(table("Input features")).queryByText("score")).not.toBeInTheDocument();
    expect(screen.getByText(/^3 monitored columns\./)).toBeInTheDocument();
    expect(backend.requests).toContain(FEATURES);
  });

  it("filters to drifted features, keeping the choice in the URL", async () => {
    const user = userEvent.setup();
    const backend = show();
    await screen.findByRole("table", { name: "Input features" });

    await user.click(screen.getByRole("checkbox", { name: "Only drifted" }));

    expect(await screen.findByText(/^2 of 3 monitored columns drifted\./)).toBeInTheDocument();
    expect(within(table("Input features")).queryByText("region")).not.toBeInTheDocument();
    expect(backend.requests).toContain(DRIFTED);

    await user.click(screen.getByRole("checkbox", { name: "Only drifted" }));
    expect(await screen.findByText(/^3 monitored columns\./)).toBeInTheDocument();
  });

  it("opens with the filter on when the URL says so", async () => {
    const backend = show({}, `/runs/${RUN_ID}?drifted=true`);

    expect(await screen.findByText(/^2 of 3 monitored columns drifted\./)).toBeInTheDocument();
    expect(screen.getByRole("checkbox", { name: "Only drifted" })).toBeChecked();
    expect(backend.requests).not.toContain(FEATURES);
  });

  it("says so when no feature drifted", async () => {
    show(
      { [DRIFTED]: { status: 200, body: { ...features(), returnedFeatures: 0, features: [] } } },
      `/runs/${RUN_ID}?drifted=true`,
    );

    expect(await screen.findByText("No feature drifted.")).toBeInTheDocument();
  });

  it("shows too little data, quality flags, a raised threshold and categorical warnings", async () => {
    const results = features();
    const age = feature(results, "age");
    Object.assign(age, {
      status: "insufficient_data",
      drift_detected: false,
      drift: null,
      valid_count_current: 12,
      missing_rate_current: 0.85,
      flags: ["missing_rate_change"],
    });
    const region = feature(results, "region");
    const categorical = region.drift as CategoricalDrift;
    Object.assign(categorical, {
      noise_floor: 0.14,
      effective_threshold: 0.14,
      unseen_categories: ["central", "islands"],
      n_unseen_categories: 3,
      warnings: ["chi-square pooled 2 sparse categories"],
    });
    Object.assign(region, {
      flags: ["unseen_categories", "schema_violation"],
      invalid_rate_current: 0.025,
    });
    show({ [FEATURES]: { status: 200, body: results } });
    await screen.findByRole("table", { name: "Input features" });

    const ageRow = row(table("Input features"), "age");
    expect(ageRow.getByText("Too little data (12 valid values)")).toBeInTheDocument();
    expect(ageRow.getByText("0% → 85%")).toBeInTheDocument();
    expect(ageRow.getByText("Missing rate changed")).toBeInTheDocument();

    const regionRow = row(table("Input features"), "region");
    expect(regionRow.getByText("(raised from 0.100)")).toBeInTheDocument();
    expect(regionRow.getByText("Unseen categories (3: central, islands, …)")).toBeInTheDocument();
    expect(regionRow.getByText("Invalid values (2.5%)")).toBeInTheDocument();
    expect(regionRow.getByText("chi-square pooled 2 sparse categories")).toBeInTheDocument();
  });

  it("shows batch issues, engine warnings and undetermined prediction drift", async () => {
    const run = fixtureBody("run-succeeded") as Run;
    const result = run.result;
    expect(result).not.toBeNull();
    if (result) {
      result.issues = [
        {
          code: "extra_column",
          severity: "warning",
          message: "column 'note' is ignored",
          column: "note",
        },
      ];
      result.warnings = ["profile was built by an older engine"];
      Object.assign(result.summary, {
        prediction_drift: null,
        n_insufficient_data: 1,
        n_with_quality_flags: 2,
      });
    }
    show({ [RUN]: { status: 200, body: run } });

    expect(
      await screen.findByRole("list", { name: "Issues found in the batch" }),
    ).toHaveTextContent("Warning: column 'note' is ignored");
    expect(screen.getByRole("list", { name: "Engine warnings" })).toHaveTextContent(
      "profile was built by an older engine",
    );
    expect(card("Prediction")).toHaveTextContent("Not determined");
    expect(card("Prediction")).toHaveTextContent("no prediction column, or it had too little data");
    expect(card("Input features")).toHaveTextContent(
      "1 of 2 had too little data to evaluate (fewer than 30 valid values)",
    );
    expect(card("Input features")).toHaveTextContent("2 have data-quality flags.");
  });

  it("says no feature could be evaluated instead of '0 of 0'", async () => {
    const run = fixtureBody("run-succeeded") as Run;
    if (run.result) {
      Object.assign(run.result.summary, {
        n_evaluated: 0,
        n_drifted: 0,
        n_insufficient_data: 2,
        drift_share: null,
        dataset_drift: null,
      });
    }
    show({ [RUN]: { status: 200, body: run } });

    await screen.findByRole("heading", { name: "Input features" });
    const inputs = card("Input features");
    expect(inputs).toHaveTextContent("Not determined");
    expect(inputs).toHaveTextContent("No input feature had enough data to evaluate.");
    expect(inputs).not.toHaveTextContent("0 of 0");
  });

  it("opens a numeric feature's chart with the bins PSI compared", async () => {
    const user = userEvent.setup();
    show();
    await screen.findByRole("table", { name: "Input features" });
    const age = feature(features(), "age").drift as NumericDrift;
    const edges = age.bin_edges ?? [];
    expect(edges).toHaveLength(age.n_bins - 1);

    const toggle = screen.getByRole("button", { name: "Show the distribution of age" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    await user.click(toggle);

    expect(toggle).toHaveAttribute("aria-expanded", "true");
    const chart = screen.getByRole("figure", {
      name: "age: share of rows per reference quantile bin",
    });
    expect(within(chart).getByRole("img")).toBeInTheDocument();
    expect(chart.querySelectorAll("rect.bar-reference")).toHaveLength(age.n_bins);
    expect(chart.querySelectorAll("rect.bar-current")).toHaveLength(age.n_bins);

    const values = within(chart).getAllByRole("row").slice(1);
    expect(values).toHaveLength(age.n_bins);
    const first = edges[0] ?? 0;
    const last = edges.at(-1) ?? 0;
    const format = new Intl.NumberFormat(undefined, { maximumSignificantDigits: 4 });
    expect(values[0]).toHaveTextContent(`≤ ${format.format(first)}`);
    expect(values.at(-1)).toHaveTextContent(`> ${format.format(last)}`);
    expect(values.at(-1)).toHaveTextContent(formatShare(age.current_proportions.at(-1) ?? 0));
    expect(screen.queryByText(/bins are numbered/)).not.toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Hide the distribution of age" }));
    expect(screen.queryByRole("figure")).not.toBeInTheDocument();
  });

  it("opens a categorical feature's chart with one bar pair per category", async () => {
    const user = userEvent.setup();
    const results = features();
    const region = feature(results, "region");
    const drift = region.drift as CategoricalDrift;
    drift.categories = [...drift.categories, "central"];
    drift.reference_proportions = [...drift.reference_proportions, 0];
    drift.current_proportions = [...drift.current_proportions, 0.05];
    show({ [FEATURES]: { status: 200, body: results } });
    await screen.findByRole("table", { name: "Input features" });

    await user.click(screen.getByRole("button", { name: "Show the distribution of region" }));

    const chart = screen.getByRole("figure", { name: "region: share of rows per category" });
    expect(chart.querySelectorAll("rect.bar-current")).toHaveLength(drift.categories.length);
    expect(within(chart).getByRole("rowheader", { name: /^central/ })).toHaveTextContent(
      "central (new)",
    );
    expect(within(chart).getByText("* Not in the reference data.")).toBeInTheDocument();
  });

  it("numbers the bins of a run recorded before bin ranges existed", async () => {
    const user = userEvent.setup();
    const results = features();
    delete (feature(results, "age").drift as NumericDrift).bin_edges;
    show({ [FEATURES]: { status: 200, body: results } });
    await screen.findByRole("table", { name: "Input features" });

    await user.click(screen.getByRole("button", { name: "Show the distribution of age" }));

    const chart = screen.getByRole("figure");
    expect(within(chart).getByRole("rowheader", { name: "Bin 1" })).toBeInTheDocument();
    expect(screen.getByText(/bins are numbered/)).toBeInTheDocument();
  });

  it("offers no chart for a feature with too little data", async () => {
    const results = features();
    Object.assign(feature(results, "age"), { status: "insufficient_data", drift: null });
    show({ [FEATURES]: { status: 200, body: results } });
    await screen.findByRole("table", { name: "Input features" });

    expect(
      screen.queryByRole("button", { name: "Show the distribution of age" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Show the distribution of region" }),
    ).toBeInTheDocument();
  });

  it("shows a failed run's problem kind, message and issues, and no features", async () => {
    const failed = `/api/v1/runs/${FAILED_ID}`;
    const backend = renderApp(`/runs/${FAILED_ID}`, { [failed]: "run-failed", [MODEL]: "model" });

    const failure = await screen.findByRole("region", { name: "The run failed" });
    expect(failure).toHaveTextContent("Problem: schema-mismatch");
    expect(failure).toHaveTextContent("the current batch is missing monitored columns");
    expect(within(failure).getByRole("list", { name: "What was wrong" })).toHaveTextContent(
      "Error: required column 'region' is missing",
    );
    expect(screen.queryByRole("heading", { name: "Features" })).not.toBeInTheDocument();
    expect(backend.requests.some((url) => url.includes("/features"))).toBe(false);
  });

  it("polls a run in progress until it finishes, then loads its features", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const pending = fixtureBody("run-accepted") as Run;
    const running: Run = {
      ...pending,
      status: "RUNNING",
      startedAt: SUCCEEDED.startedAt,
    };
    const answers = [pending, running, fixtureBody("run-succeeded") as Run];
    const backend = show({
      [RUN]: () => Promise.resolve(json(200, answers.shift() ?? answers.at(-1))),
    });

    expect(await screen.findByText(/Waiting to start\./)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Pending");

    await act(() => vi.advanceTimersByTimeAsync(RUN_POLL_INTERVAL_MS));
    expect(await screen.findByText(/Checking for drift\./)).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Running");

    await act(() => vi.advanceTimersByTimeAsync(RUN_POLL_INTERVAL_MS));
    expect(await screen.findByRole("table", { name: "Input features" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { level: 1 })).toHaveTextContent("Succeeded");

    await act(() => vi.advanceTimersByTimeAsync(RUN_POLL_INTERVAL_MS * 3));
    expect(backend.requests.filter((url) => url === RUN)).toHaveLength(3);
  });

  it("stops polling on a failed poll and starts again on retry", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup({ advanceTimers: (ms) => vi.advanceTimersByTime(ms) });
    const backend = show({ [RUN]: "run-accepted" });
    expect(await screen.findByText(/Waiting to start\./)).toBeInTheDocument();

    backend.answer(RUN, "refused");
    await act(() => vi.advanceTimersByTimeAsync(RUN_POLL_INTERVAL_MS));
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load the run.");

    await act(() => vi.advanceTimersByTimeAsync(RUN_POLL_INTERVAL_MS * 3));
    expect(backend.requests.filter((url) => url === RUN)).toHaveLength(2);

    backend.answer(RUN, "run-succeeded");
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("table", { name: "Input features" })).toBeInTheDocument();
  });

  it.each([
    ["an unknown id", RUN_ID, "problem-run-not-found"],
    ["a malformed id", "not-a-uuid", "problem-invalid-parameter"],
  ])("says there is no such run for %s", async (_, id, problem) => {
    renderApp(`/runs/${id}`, { [`/api/v1/runs/${id}`]: problem });

    expect(await screen.findByText("There is no run with this id.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the summary when only the feature results fail", async () => {
    show({ [FEATURES]: "refused" });

    const section = await screen.findByRole("region", { name: "Features" });
    expect(await within(section).findByRole("alert")).toHaveTextContent(
      "Could not load feature results.",
    );
    expect(card("Input features")).toHaveTextContent("Dataset drift");
  });

  it("falls back to a plain model link when the model cannot be loaded", async () => {
    const backend = show({ [MODEL]: "refused" });

    expect(await screen.findByRole("heading", { level: 1 })).toBeInTheDocument();
    expect(backend.requests).toContain(MODEL);
    // Let the failed model request settle before checking the fallback.
    await act(() => new Promise((resolve) => setTimeout(resolve, 50)));
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Model" })).toHaveAttribute(
      "href",
      `/models/${MODEL_ID}`,
    );
  });
});
