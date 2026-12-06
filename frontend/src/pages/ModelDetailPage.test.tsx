import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type { Model, Page, Reference, Run } from "../api/index.ts";
import { fixtureBody, renderApp, type Answer } from "../test/renderApp.tsx";

// From the recordings, so re-recording does not break the tests.
const RECORDED_MODEL = fixtureBody("model") as Model;
const MODEL_ID = RECORDED_MODEL.id;
const MODEL = `/api/v1/models/${MODEL_ID}`;
const REFERENCE = `${MODEL}/reference`;
const RUNS = `${MODEL}/runs?page=0&size=10`;

function show(answers: Partial<Record<"model" | "reference" | "runs", Answer>> = {}) {
  return renderApp(`/models/${MODEL_ID}`, {
    [MODEL]: answers.model ?? "model",
    [REFERENCE]: answers.reference ?? "reference",
    [RUNS]: answers.runs ?? "run-page",
  });
}

function section(name: string): HTMLElement {
  const heading = screen.getByRole("heading", { name });
  const element = heading.closest("section");
  expect(element).not.toBeNull();
  return element as HTMLElement;
}

/** The table row containing `text`. */
function rowWith(container: HTMLElement, text: string): HTMLElement {
  const row = within(container).getByText(text).closest("tr");
  expect(row).not.toBeNull();
  return row as HTMLElement;
}

describe("model detail", () => {
  it("shows the model and its configured columns", async () => {
    const backend = show();

    expect(
      await screen.findByRole("heading", { level: 1, name: RECORDED_MODEL.name }),
    ).toBeInTheDocument();
    expect(screen.getByText("Binary classification")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Models" })).toHaveAttribute("href", "/");
    expect([...backend.requests].sort()).toEqual([MODEL, REFERENCE, RUNS].sort());
  });

  it("shows the reference: inferred types, roles, exclusions and the baseline", async () => {
    show();
    await screen.findByRole("heading", { name: "Reference data" });
    const reference = section("Reference data");

    expect(await within(reference).findByText("reference.csv")).toBeInTheDocument();
    expect(within(reference).getByText("51.1 KB")).toBeInTheDocument();
    expect(
      within(reference).getByText("3 of 5 columns are monitored for drift."),
    ).toBeInTheDocument();

    const columnRow = (name: string) => within(rowWith(reference, name));
    expect(columnRow("age").getByText("Numeric")).toBeInTheDocument();
    expect(columnRow("age").getByText("Feature")).toBeInTheDocument();
    expect(columnRow("age").getByText("Yes")).toBeInTheDocument();
    expect(columnRow("score").getByText("Prediction")).toBeInTheDocument();
    expect(columnRow("application").getByText("Record id")).toBeInTheDocument();
    expect(columnRow("application").getByText("No: record id column")).toBeInTheDocument();
    expect(columnRow("defaulted").getByText("Boolean")).toBeInTheDocument();
    expect(columnRow("defaulted").getByText("No: target column")).toBeInTheDocument();

    expect(within(rowWith(reference, "roc_auc")).getByText("0.730")).toBeInTheDocument();
    expect(within(rowWith(reference, "accuracy")).getByText("0.732")).toBeInTheDocument();
    expect(
      within(reference).getByText(/over 2,000 rows, positive class "true"/),
    ).toBeInTheDocument();
  });

  it("lists reference issues and explains a missing baseline", async () => {
    const body = fixtureBody("reference") as Reference;
    body.issues = [
      {
        code: "extra_column",
        severity: "warning",
        message: "column 'note' is ignored",
        column: "note",
      },
    ];
    body.performanceBaseline = null;
    show({ reference: { status: 200, body } });

    const issues = await screen.findByRole("list", { name: "Issues found in the reference" });
    expect(issues).toHaveTextContent("Warning: column 'note' is ignored");
    expect(
      screen.getByText(/the reference has no prediction and target columns/),
    ).toBeInTheDocument();
  });

  it("explains a baseline that could not be computed", async () => {
    const body = fixtureBody("reference") as Reference;
    const baseline = body.performanceBaseline;
    expect(baseline).not.toBeNull();
    if (baseline) {
      baseline.metrics = {
        ...baseline.metrics,
        status: "insufficient_data",
        reason: "only 12 rows have a prediction and a target",
        metrics: {},
      };
    }
    show({ reference: { status: 200, body } });

    expect(
      await screen.findByText("Not available: only 12 rows have a prediction and a target"),
    ).toBeInTheDocument();
  });

  it("shows recent runs: drift results, failures and their messages", async () => {
    show();
    await screen.findByRole("heading", { name: "Recent runs" });
    const runs = section("Recent runs");
    await within(runs).findByText("3 runs.");

    const drifted = within(rowWith(runs, "2026-12-01.csv"));
    expect(drifted.getByText("Succeeded")).toBeInTheDocument();
    expect(drifted.getByText("800")).toBeInTheDocument();
    expect(drifted.getByText("1 of 2")).toBeInTheDocument();
    expect(drifted.getAllByText("Yes")).toHaveLength(2);

    const clean = within(rowWith(runs, "2026-12-02.csv"));
    expect(clean.getByText("0 of 2")).toBeInTheDocument();
    expect(clean.getAllByText("No")).toHaveLength(2);

    const runLinks = within(runs)
      .getAllByRole("link")
      .filter((link) => link.getAttribute("href")?.startsWith("/runs/"));
    expect(runLinks.map((link) => link.getAttribute("href"))).toEqual(
      (fixtureBody("run-page") as Page<Run>).items.map((run) => `/runs/${run.id}`),
    );

    const failed = within(rowWith(runs, "broken.csv"));
    expect(failed.getByText("Failed")).toBeInTheDocument();
    expect(failed.getByText("the current batch is missing monitored columns")).toBeInTheDocument();
  });

  it("shows runs still in progress and undetermined drift", async () => {
    const page = fixtureBody("run-page") as Page<Run>;
    const pending = fixtureBody("run-accepted") as Run;
    const succeeded = page.items[1] as Run;
    if (succeeded.result) {
      succeeded.result.summary.prediction_drift = null;
    }
    page.items = [
      { ...pending, currentDataset: { ...pending.currentDataset, originalFilename: "new.csv" } },
      succeeded,
    ];
    page.totalItems = 2;
    show({ runs: { status: 200, body: page } });

    const runs = await screen
      .findByRole("heading", { name: "Recent runs" })
      .then(() => section("Recent runs"));
    const row = within(
      await within(runs)
        .findByText("new.csv")
        .then((cell) => cell.closest("tr") as HTMLElement),
    );
    expect(row.getByText("Pending")).toBeInTheDocument();
    expect(row.getByText("In progress")).toBeInTheDocument();
    expect(within(rowWith(runs, "2026-12-02.csv")).getByText("—")).toBeInTheDocument();
  });

  it("says how many runs exist when only the most recent are shown", async () => {
    const page = fixtureBody("run-page") as Page<Run>;
    page.totalItems = 25;
    show({ runs: { status: 200, body: page } });

    expect(await screen.findByText("The 3 most recent of 25 runs.")).toBeInTheDocument();
  });

  it("refreshes the runs on request", async () => {
    const user = userEvent.setup();
    const backend = show({
      runs: {
        status: 200,
        body: { ...(fixtureBody("run-page") as Page<Run>), items: [], totalItems: 0 },
      },
    });

    expect(await screen.findByText("No runs yet.")).toBeInTheDocument();
    backend.answer(RUNS, "run-page");
    await user.click(screen.getByRole("button", { name: "Refresh" }));

    expect(await screen.findByText("3 runs.")).toBeInTheDocument();
    expect(backend.requests.filter((url) => url === RUNS)).toHaveLength(2);
  });

  it("treats a model without reference data as a normal state", async () => {
    show({
      reference: "problem-reference-not-found",
      runs: {
        status: 200,
        body: { ...(fixtureBody("run-page") as Page<Run>), items: [], totalItems: 0 },
      },
    });

    expect(await screen.findByText("No reference data yet.")).toBeInTheDocument();
    expect(await screen.findByText("No runs yet.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("says so when the model does not exist", async () => {
    show({
      model: "problem-model-not-found",
      reference: "problem-model-not-found",
      runs: "problem-model-not-found",
    });

    expect(await screen.findByText("There is no model with this id.")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Back to all models" })).toHaveAttribute("href", "/");
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("treats a malformed id like an unknown one", async () => {
    renderApp("/models/not-a-uuid", {
      "/api/v1/models/not-a-uuid": "problem-invalid-parameter",
      "/api/v1/models/not-a-uuid/reference": "problem-invalid-parameter",
      "/api/v1/models/not-a-uuid/runs?page=0&size=10": "problem-invalid-parameter",
    });

    expect(await screen.findByText("There is no model with this id.")).toBeInTheDocument();
    expect(screen.queryByRole("alert")).not.toBeInTheDocument();
  });

  it("keeps the reference visible when only the runs fail, and retries them", async () => {
    const user = userEvent.setup();
    const backend = show({ runs: "refused" });

    const runs = await screen
      .findByRole("heading", { name: "Recent runs" })
      .then(() => section("Recent runs"));
    const alert = await within(runs).findByRole("alert");
    expect(alert).toHaveTextContent("Could not load runs.");
    expect(await screen.findByText("reference.csv")).toBeInTheDocument();

    backend.answer(RUNS, "run-page");
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await within(runs).findByText("3 runs.")).toBeInTheDocument();
  });

  it("reports a failed model request with a retry", async () => {
    show({ model: "refused" });

    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("Could not load the model.");
    expect(within(alert).getByRole("button", { name: "Try again" })).toBeInTheDocument();
  });
});
