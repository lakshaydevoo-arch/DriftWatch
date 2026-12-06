import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { FeatureHistory, Model, Page, Run } from "../api/index.ts";
import { fixtureBody, renderApp, type Answer } from "../test/renderApp.tsx";

// Ids and names come from the recordings, so re-recording does not break the tests.
const MODEL = fixtureBody("model") as Model;
const RUNS = fixtureBody("run-page") as Page<Run>;
const PREDICTION = MODEL.predictionColumn ?? "score";
const BASE = `/api/v1/models/${MODEL.id}`;

function runsUrl(page = 0) {
  return `${BASE}/runs?page=${String(page)}&size=50`;
}

function historyUrl(feature: string, page = 0) {
  return `${BASE}/feature-history?feature=${encodeURIComponent(feature)}&page=${String(page)}&size=50`;
}

/** The recorded numeric history, relabelled as another feature. */
function historyOf(feature: string): { status: number; body: FeatureHistory } {
  const history = fixtureBody("feature-history") as FeatureHistory;
  return {
    status: 200,
    body: {
      ...history,
      feature,
      items: history.items.map((item) =>
        item.result ? { ...item, result: { ...item.result, name: feature } } : item,
      ),
    },
  };
}

function show(answers: Record<string, Answer> = {}, query = "") {
  return renderApp(`/models/${MODEL.id}/runs${query}`, {
    [BASE]: "model",
    [`${BASE}/reference`]: "reference",
    [runsUrl()]: "run-page",
    [historyUrl(PREDICTION)]: historyOf(PREDICTION),
    ...answers,
  });
}

describe("run history", () => {
  it("charts input drift per run and lists the runs", async () => {
    show();

    expect(
      await screen.findByRole("heading", { level: 1, name: "Run history" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: MODEL.name })).toHaveAttribute(
      "href",
      `/models/${MODEL.id}`,
    );

    const inputs = await screen.findByRole("figure", {
      name: "Share of input features that drifted",
    });
    const succeeded = RUNS.items.filter((run) => run.result !== null);
    const drifted = succeeded.filter((run) => run.result?.summary.dataset_drift === true);
    expect(inputs.querySelectorAll("circle.trend-point")).toHaveLength(succeeded.length);
    expect(inputs.querySelectorAll("circle.trend-point-flagged")).toHaveLength(drifted.length);

    const table = within(screen.getByRole("region", { name: "Runs" })).getByRole("table");
    expect(within(table).getAllByRole("row")).toHaveLength(RUNS.items.length + 1);
    expect(
      screen.getByText(
        new RegExp(`^${String(RUNS.items.length)} of ${String(RUNS.totalItems)} runs`),
      ),
    ).toBeInTheDocument();
  });

  it("shows prediction drift over time by default", async () => {
    const backend = show();

    const chart = await screen.findByRole("figure", { name: `${PREDICTION}: PSI per run` });
    expect(screen.getByRole("heading", { name: "Prediction drift" })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Feature" })).toHaveValue(PREDICTION);
    expect(chart.querySelectorAll("circle.trend-point").length).toBeGreaterThan(0);
    expect(backend.requests).toContain(historyUrl(PREDICTION));
  });

  it("switches the trend to another feature, keeping it in the URL", async () => {
    const user = userEvent.setup();
    const backend = show({ [historyUrl("region")]: "feature-history-categorical" });
    await screen.findByRole("figure", { name: `${PREDICTION}: PSI per run` });

    await user.selectOptions(screen.getByRole("combobox", { name: "Feature" }), "region");

    expect(
      await screen.findByRole("figure", { name: "region: Jensen–Shannon distance per run" }),
    ).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Feature drift" })).toBeInTheDocument();
    expect(backend.requests).toContain(historyUrl("region"));
  });

  it("offers the monitored columns, prediction first", async () => {
    show();
    const select = await screen.findByRole("combobox", { name: "Feature" });

    expect(
      within(select)
        .getAllByRole("option")
        .map((option) => option.textContent),
    ).toEqual([`${PREDICTION} (prediction)`, "age", "region"]);
  });

  it("reads page and feature from the URL and keeps the feature when paging", async () => {
    const page = { ...RUNS, page: 1, size: 50, totalItems: 120, totalPages: 3 };
    const backend = show(
      { [runsUrl(1)]: { status: 200, body: page }, [historyUrl("age", 1)]: "feature-history" },
      "?page=2&feature=age",
    );

    expect(await screen.findByRole("figure", { name: "age: PSI per run" })).toBeInTheDocument();
    const pager = screen.getByRole("navigation", { name: "Pages of runs" });
    expect(pager).toHaveTextContent("Page 2 of 3");
    expect(within(pager).getByRole("link", { name: "Newer runs" })).toHaveAttribute(
      "href",
      `/models/${MODEL.id}/runs?feature=age`,
    );
    expect(within(pager).getByRole("link", { name: "Older runs" })).toHaveAttribute(
      "href",
      `/models/${MODEL.id}/runs?page=3&feature=age`,
    );
    expect(backend.requests).toEqual(expect.arrayContaining([runsUrl(1), historyUrl("age", 1)]));
  });

  it("says so when no run on the page has statistics for the feature", async () => {
    const empty = historyOf(PREDICTION);
    empty.body.items = empty.body.items.map((item) => ({ ...item, result: null }));
    show({ [historyUrl(PREDICTION)]: empty });

    expect(
      await screen.findByText(`No run on this page has drift statistics for ${PREDICTION}.`),
    ).toBeInTheDocument();
  });

  it("keeps the runs when the feature history fails", async () => {
    show({ [historyUrl(PREDICTION)]: "refused" });

    const section = await screen.findByRole("region", { name: "Prediction drift" });
    expect(await within(section).findByRole("alert")).toHaveTextContent(
      `Could not load the history of ${PREDICTION}.`,
    );
    expect(
      screen.getByRole("figure", { name: "Share of input features that drifted" }),
    ).toBeInTheDocument();
  });

  it("shows input drift without a feature trend when there is no reference", async () => {
    show({ [`${BASE}/reference`]: "problem-reference-not-found" });

    expect(
      await screen.findByRole("figure", { name: "Share of input features that drifted" }),
    ).toBeInTheDocument();
    expect(screen.queryByRole("combobox")).not.toBeInTheDocument();
  });

  it("explains an empty history", async () => {
    show({
      [runsUrl()]: { status: 200, body: { ...RUNS, items: [], totalItems: 0, totalPages: 0 } },
    });
    expect(await screen.findByText("No runs yet.")).toBeInTheDocument();
  });

  it("says when the page is past the last one", async () => {
    show(
      { [runsUrl(8)]: { status: 200, body: { ...RUNS, items: [], page: 8, totalPages: 1 } } },
      "?page=9",
    );
    expect(await screen.findByText("There is no page 9.")).toBeInTheDocument();
  });

  it("says so when the model does not exist", async () => {
    show({ [BASE]: "problem-model-not-found" });

    expect(await screen.findByText("There is no model with this id.")).toBeInTheDocument();
  });

  it("is linked from the model page", async () => {
    renderApp(`/models/${MODEL.id}`, {
      [BASE]: "model",
      [`${BASE}/reference`]: "reference",
      [`${BASE}/runs?page=0&size=10`]: "run-page",
    });

    expect(await screen.findByRole("link", { name: "Run history and trends" })).toHaveAttribute(
      "href",
      `/models/${MODEL.id}/runs`,
    );
  });
});
