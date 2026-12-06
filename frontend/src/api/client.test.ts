import { createApiClient } from "./client.ts";
import { fixture, fixtureNames } from "./fixtures.ts";
import {
  ApiError,
  ProblemError,
  UnavailableError,
  UnexpectedResponseError,
  isProblem,
  problemKind,
} from "./problem.ts";
import type { Run } from "./types.ts";

interface Recorded {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: RequestInit["body"];
}

/** A fetch that answers with a recorded fixture (or a custom response) and records the call. */
function fakeFetch(answer: string | (() => Response | Promise<Response>)) {
  const calls: Recorded[] = [];
  // The client always passes a URL string.
  const fetchFn = vi.fn((url: string, init?: RequestInit) => {
    calls.push({
      url,
      method: init?.method ?? "GET",
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: init?.body,
    });
    if (typeof answer === "function") {
      return Promise.resolve(answer());
    }
    const { status, body } = fixture(answer);
    const problem = status >= 400;
    return Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: {
          "Content-Type": problem ? "application/problem+json" : "application/json",
        },
      }),
    );
  });
  return { calls, fetch: fetchFn as unknown as typeof fetch };
}

function client(answer: Parameters<typeof fakeFetch>[0], baseUrl?: string) {
  const fake = fakeFetch(answer);
  const api = createApiClient(
    baseUrl === undefined ? { fetch: fake.fetch } : { fetch: fake.fetch, baseUrl },
  );
  return { api, calls: fake.calls };
}

function only<T>(items: T[]): T {
  expect(items).toHaveLength(1);
  return items[0] as T;
}

/** The rejection of `promise`, failing the test if it resolves. */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error("expected the call to fail");
}

/** The rejection, asserted to be a ProblemError. */
async function problemFrom(promise: Promise<unknown>): Promise<ProblemError> {
  const error = await rejection(promise);
  expect(error).toBeInstanceOf(ProblemError);
  return error as ProblemError;
}

// Ids come from the recordings, so re-recording does not break the tests.
const MODEL_ID = (fixture("model").body as { id: string }).id;
const RUN_ID = (fixture("run-succeeded").body as { id: string }).id;

describe("requests", () => {
  it("lists models with paging parameters, relative to the same origin", async () => {
    const { api, calls } = client("model-page");

    const page = await api.listModels({ page: 2, size: 5 });

    const call = only(calls);
    expect(call.url).toBe("/api/v1/models?page=2&size=5");
    expect(call.method).toBe("GET");
    expect(call.headers["Accept"]).toBe("application/json");
    expect(page.items[0]?.taskType).toBe("BINARY_CLASSIFICATION");
  });

  it("uses no query string when paging is left to the backend", async () => {
    const { api, calls } = client("model-page");

    await api.listModels();

    expect(only(calls).url).toBe("/api/v1/models");
  });

  it("prefixes a configured base URL", async () => {
    const { api, calls } = client("model", "https://dw.example.test");

    await api.getModel(MODEL_ID);

    expect(only(calls).url).toBe(`https://dw.example.test/api/v1/models/${MODEL_ID}`);
  });

  it("creates a model with a JSON body", async () => {
    const { api, calls } = client("model-created");

    const model = await api.createModel({
      name: "credit-risk",
      taskType: "BINARY_CLASSIFICATION",
      predictionColumn: "score",
    });

    const call = only(calls);
    expect(call.method).toBe("POST");
    expect(call.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(call.body as string)).toEqual({
      name: "credit-risk",
      taskType: "BINARY_CLASSIFICATION",
      predictionColumn: "score",
    });
    expect(model.recordIdColumn).toBe("application");
  });

  it("encodes ids in paths", async () => {
    const { api, calls } = client("model");

    await api.getModel("a/b?c");

    expect(only(calls).url).toBe("/api/v1/models/a%2Fb%3Fc");
  });

  it("registers a reference as multipart with the file and JSON options", async () => {
    const { api, calls } = client("reference-created");
    const file = new File(["age\n1\n"], "reference.csv", { type: "text/csv" });

    const reference = await api.registerReference(MODEL_ID, file, { exclude: ["region"] });

    const call = only(calls);
    expect(call.url).toBe(`/api/v1/models/${MODEL_ID}/reference`);
    expect(call.method).toBe("POST");
    // The browser sets the multipart boundary; a hand-set Content-Type would break it.
    expect(call.headers["Content-Type"]).toBeUndefined();
    const form = call.body as FormData;
    expect((form.get("file") as File).name).toBe("reference.csv");
    expect(JSON.parse(form.get("options") as string)).toEqual({ exclude: ["region"] });
    expect(reference.columns.find((c) => c.role === "prediction")?.name).toBe("score");
    expect(reference.performanceBaseline?.metrics.status).toBe("evaluated");
  });

  it("leaves the options part out when there are none", async () => {
    const { api, calls } = client("reference-created");

    await api.registerReference(MODEL_ID, new File(["a\n1\n"], "r.csv"));

    expect((only(calls).body as FormData).has("options")).toBe(false);
  });

  it("submits a run with the batch as 'current' and an optional config", async () => {
    const { api, calls } = client("run-accepted");

    const run = await api.submitRun(MODEL_ID, new File(["a\n1\n"], "today.csv"), {
      numeric: { psi_threshold: 0.25 },
    });

    const call = only(calls);
    expect(call.url).toBe(`/api/v1/models/${MODEL_ID}/runs`);
    const form = call.body as FormData;
    expect((form.get("current") as File).name).toBe("today.csv");
    expect(JSON.parse(form.get("config") as string)).toEqual({ numeric: { psi_threshold: 0.25 } });
    expect(run.status).toBe("PENDING");
    expect(run.result).toBeNull();
  });

  it("reads runs, run history and per-feature results with the drifted filter", async () => {
    const run = await client("run-succeeded").api.getRun(RUN_ID);
    expect(run.result?.summary.prediction_drift).toBe(true);

    const history = client("run-page");
    const page = await history.api.listRuns(MODEL_ID, { size: 10 });
    expect(only(history.calls).url).toBe(`/api/v1/models/${MODEL_ID}/runs?size=10`);
    expect(page.items.map((r: Run) => r.status)).toEqual(["FAILED", "SUCCEEDED", "SUCCEEDED"]);

    const features = client("run-features-drifted");
    const results = await features.api.getRunFeatures(RUN_ID, { drifted: true });
    expect(only(features.calls).url).toBe(`/api/v1/runs/${RUN_ID}/features?drifted=true`);
    expect(results.features.every((f) => f.drift_detected)).toBe(true);
  });

  it("reads a feature's history with the feature name encoded and paging after it", async () => {
    const paged = client("feature-history");
    const history = await paged.api.getFeatureHistory(MODEL_ID, "age", { page: 1, size: 50 });
    expect(only(paged.calls).url).toBe(
      `/api/v1/models/${MODEL_ID}/feature-history?feature=age&page=1&size=50`,
    );
    expect(history.feature).toBe("age");

    const odd = client("feature-history");
    await odd.api.getFeatureHistory(MODEL_ID, "net income/€ & tax");
    expect(only(odd.calls).url).toBe(
      `/api/v1/models/${MODEL_ID}/feature-history?feature=net%20income%2F%E2%82%AC%20%26%20tax`,
    );
  });

  it("narrows per-feature drift by kind", async () => {
    const { features } = await client("run-features").api.getRunFeatures(RUN_ID);

    const kinds = features.map((feature) => {
      const drift = feature.drift;
      if (drift === null) {
        return "none";
      }
      // The discriminant gives the kind-specific fields without casts.
      return drift.kind === "numeric"
        ? `numeric psi=${drift.psi.toFixed(2)}`
        : `categorical js=${drift.js_distance.toFixed(2)}`;
    });
    expect(kinds).toEqual(["numeric psi=0.92", "categorical js=0.01", "numeric psi=1.48"]);
  });

  it("uploads labels as 'labels' and reads them back", async () => {
    const upload = client("labels-created");
    const labels = await upload.api.uploadLabels(RUN_ID, new File(["x"], "labels.csv"), {
      probability_threshold: 0.4,
    });
    const form = only(upload.calls).body as FormData;
    expect(only(upload.calls).url).toBe(`/api/v1/runs/${RUN_ID}/labels`);
    expect((form.get("labels") as File).name).toBe("labels.csv");
    expect(JSON.parse(form.get("config") as string)).toEqual({ probability_threshold: 0.4 });
    expect(labels.join.join_rate).toBe(0.875);
    expect(labels.degradation?.degraded).toBe(true);

    const read = client("labels");
    await read.api.getLabels(RUN_ID);
    expect(only(read.calls).url).toBe(`/api/v1/runs/${RUN_ID}/labels`);
  });

  it("passes an abort signal through and rethrows the abort unchanged", async () => {
    const controller = new AbortController();
    const { api, calls } = client(() => {
      throw new DOMException("aborted", "AbortError");
    });
    controller.abort();

    await expect(api.getModel(MODEL_ID, { signal: controller.signal })).rejects.toMatchObject({
      name: "AbortError",
    });
    expect(calls).toHaveLength(1);
  });
});

describe("problem responses", () => {
  const problems = fixtureNames().filter((name) => name.startsWith("problem-"));

  it("are recorded for the expected kinds", () => {
    expect(problems.sort()).toEqual(
      [
        "problem-duplicate-record-ids",
        "problem-invalid-csv",
        "problem-invalid-parameter",
        "problem-invalid-request",
        "problem-labels-not-found",
        "problem-model-name-taken",
        "problem-model-not-found",
        "problem-reference-not-found",
        "problem-reference-required",
        "problem-run-not-found",
        "problem-run-not-succeeded",
      ].sort(),
    );
  });

  it.each(problems)("%s becomes a ProblemError of that kind", async (name) => {
    const expectedKind = name.replace("problem-", "");
    const { status } = fixture(name);

    const error: unknown = await rejection(client(name).api.getModel(MODEL_ID));

    expect(error).toBeInstanceOf(ProblemError);
    expect(error).toBeInstanceOf(ApiError);
    const problem = error as ProblemError;
    expect(problem.kind).toBe("problem");
    expect(problem.problemKind).toBe(expectedKind);
    expect(problem.status).toBe(status);
    expect(isProblem(error, expectedKind)).toBe(true);
    expect(isProblem(error, "internal-error")).toBe(false);
  });

  it("expose field errors for invalid requests", async () => {
    const error = await problemFrom(
      client("problem-invalid-request").api.createModel({
        name: "Not A Slug",
        taskType: "REGRESSION",
      }),
    );

    const [only, ...rest] = error.fieldErrors;
    expect(rest).toEqual([]);
    expect(only?.field).toBe("name");
    expect(only?.message).toContain("lowercase letters");
  });

  it("keep extension members, e.g. the run status", async () => {
    const error = await problemFrom(client("problem-run-not-succeeded").api.getRunFeatures(RUN_ID));

    expect(error.problem["runStatus"]).toBe("FAILED");
    expect(error.fieldErrors).toEqual([]);
  });

  it("read Retry-After on 503", async () => {
    const error = await problemFrom(
      client(
        () =>
          new Response(
            JSON.stringify({
              type: "urn:driftwatch:problem:run-capacity-exceeded",
              title: "Too many runs",
              status: 503,
              detail: "The run queue is full; try again later.",
            }),
            {
              status: 503,
              headers: { "Content-Type": "application/problem+json", "Retry-After": "30" },
            },
          ),
      ).api.submitRun(MODEL_ID, new File(["a"], "a.csv")),
    );

    expect(error.problemKind).toBe("run-capacity-exceeded");
    expect(error.retryAfterSeconds).toBe(30);
  });
});

describe("failures that are not problem responses", () => {
  it("a refused connection is UnavailableError without a status", async () => {
    const error = await rejection(
      client(() => {
        throw new TypeError("Failed to fetch");
      }).api.listModels(),
    );

    expect(error).toBeInstanceOf(UnavailableError);
    expect((error as UnavailableError).status).toBeNull();
    expect((error as UnavailableError).cause).toBeInstanceOf(TypeError);
  });

  it("the dev proxy's 502 with an empty body is UnavailableError", async () => {
    const error = await rejection(client(() => new Response("", { status: 502 })).api.listModels());

    expect(error).toBeInstanceOf(UnavailableError);
    expect((error as UnavailableError).status).toBe(502);
  });

  it("HTML instead of JSON is UnexpectedResponseError", async () => {
    const error = await rejection(
      client(
        () =>
          new Response("<!doctype html>", {
            status: 200,
            headers: { "Content-Type": "text/html" },
          }),
      ).api.listModels(),
    );

    expect(error).toBeInstanceOf(UnexpectedResponseError);
    expect((error as UnexpectedResponseError).kind).toBe("unexpected");
  });

  it("a broken JSON body is UnexpectedResponseError", async () => {
    const error = await rejection(
      client(
        () => new Response("{", { status: 200, headers: { "Content-Type": "application/json" } }),
      ).api.listModels(),
    );

    expect(error).toBeInstanceOf(UnexpectedResponseError);
  });

  it("an error status with a non-problem JSON body is UnexpectedResponseError", async () => {
    const error = await rejection(
      client(
        () =>
          new Response(JSON.stringify({ message: "nope" }), {
            status: 500,
            headers: { "Content-Type": "application/json" },
          }),
      ).api.listModels(),
    );

    expect(error).toBeInstanceOf(UnexpectedResponseError);
    expect((error as UnexpectedResponseError).status).toBe(500);
  });
});

describe("problemKind", () => {
  it("strips the DriftWatch prefix and leaves other types alone", () => {
    expect(problemKind("urn:driftwatch:problem:schema-mismatch")).toBe("schema-mismatch");
    expect(problemKind("about:blank")).toBe("about:blank");
  });

  it("reads a failed run's error type the same way", async () => {
    const run = await client("run-failed").api.getRun(RUN_ID);

    expect(run.status).toBe("FAILED");
    expect(problemKind(run.error?.type ?? "")).toBe("schema-mismatch");
  });
});
