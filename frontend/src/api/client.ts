/**
 * The dashboard's one way to call the backend.
 *
 * Every method resolves with the typed response body or rejects with an
 * `ApiError` (see `problem.ts`): `ProblemError` for problem responses,
 * `UnavailableError` when the backend cannot be reached, and
 * `UnexpectedResponseError` for anything else. Nothing else is thrown for an
 * HTTP failure, so callers can handle errors exhaustively by `kind`.
 *
 * URLs are relative (`/api/v1/...`) by default: in development the Vite dev
 * server proxies them to the backend, in a container a reverse proxy does
 * (ARCHITECTURE.md, decision D9).
 *
 * Responses are trusted to match `types.ts` and are not validated field by
 * field at run time; `types.test.ts` checks the types against real recorded
 * responses instead.
 */

import { ProblemError, UnavailableError, UnexpectedResponseError, asProblem } from "./problem.ts";
import type {
  CreateModelRequest,
  DriftConfigInput,
  FeatureHistory,
  FeatureResults,
  Labels,
  Model,
  Page,
  PerformanceConfigInput,
  ProfileOptions,
  Reference,
  Run,
  Uuid,
} from "./types.ts";

export interface ApiClientOptions {
  /** Prefix for every request, e.g. `https://driftwatch.example.com`. Default: same origin. */
  baseUrl?: string;
  /** Injected in tests. Default: the global `fetch`. */
  fetch?: typeof fetch;
}

export interface PageRequest {
  /** Zero-based. Default 0. */
  page?: number;
  /** 1-100. Default 20. */
  size?: number;
}

/** An abort signal for a single call, e.g. when a page unmounts. */
export interface CallOptions {
  signal?: AbortSignal;
}

export interface ApiClient {
  listModels(page?: PageRequest, options?: CallOptions): Promise<Page<Model>>;
  getModel(modelId: Uuid, options?: CallOptions): Promise<Model>;
  createModel(request: CreateModelRequest, options?: CallOptions): Promise<Model>;

  /** Uploads reference data; profiling is synchronous, so this can take a while. */
  registerReference(
    modelId: Uuid,
    file: File,
    profileOptions?: ProfileOptions,
    options?: CallOptions,
  ): Promise<Reference>;
  getReference(modelId: Uuid, options?: CallOptions): Promise<Reference>;

  /** Queues a run; resolves at once with a `PENDING` run. Poll `getRun` until it finishes. */
  submitRun(
    modelId: Uuid,
    current: File,
    config?: DriftConfigInput,
    options?: CallOptions,
  ): Promise<Run>;
  getRun(runId: Uuid, options?: CallOptions): Promise<Run>;
  /** A model's runs, newest first. */
  listRuns(modelId: Uuid, page?: PageRequest, options?: CallOptions): Promise<Page<Run>>;
  /**
   * Per-feature results of a `SUCCEEDED` run. `drifted` keeps only drifted
   * (`true`) or only undrifted (`false`) features. Other runs reject with
   * `run-not-succeeded`.
   */
  getRunFeatures(
    runId: Uuid,
    filter?: { drifted?: boolean },
    options?: CallOptions,
  ): Promise<FeatureResults>;

  /**
   * One feature across a model's runs: page `n` covers the same runs as page
   * `n` of `listRuns` with the same size.
   */
  getFeatureHistory(
    modelId: Uuid,
    feature: string,
    page?: PageRequest,
    options?: CallOptions,
  ): Promise<FeatureHistory>;

  uploadLabels(
    runId: Uuid,
    labels: File,
    config?: PerformanceConfigInput,
    options?: CallOptions,
  ): Promise<Labels>;
  getLabels(runId: Uuid, options?: CallOptions): Promise<Labels>;
}

const API = "/api/v1";

export function createApiClient(clientOptions: ApiClientOptions = {}): ApiClient {
  const baseUrl = clientOptions.baseUrl ?? "";
  const doFetch = clientOptions.fetch ?? ((input, init) => globalThis.fetch(input, init));

  async function request<T>(
    method: "GET" | "POST",
    path: string,
    body: BodyInit | undefined,
    options: CallOptions | undefined,
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (typeof body === "string") {
      headers["Content-Type"] = "application/json";
    }
    const init: RequestInit = { method, headers };
    if (body !== undefined) {
      init.body = body;
    }
    if (options?.signal) {
      init.signal = options.signal;
    }

    let response: Response;
    try {
      response = await doFetch(baseUrl + path, init);
    } catch (error) {
      // Aborts are the caller's decision, not a backend failure.
      if (error instanceof DOMException && error.name === "AbortError") {
        throw error;
      }
      throw new UnavailableError("Could not reach the DriftWatch backend.", null, {
        cause: error,
      });
    }
    return readResponse<T>(response);
  }

  const get = <T>(path: string, options?: CallOptions) =>
    request<T>("GET", path, undefined, options);
  const postJson = <T>(path: string, value: unknown, options?: CallOptions) =>
    request<T>("POST", path, JSON.stringify(value), options);
  const postForm = <T>(
    path: string,
    fileField: string,
    file: File,
    jsonField: string,
    json: object | undefined,
    options?: CallOptions,
  ) => {
    const form = new FormData();
    form.append(fileField, file, file.name);
    if (json !== undefined) {
      form.append(jsonField, JSON.stringify(json));
    }
    return request<T>("POST", path, form, options);
  };

  const id = encodeURIComponent;

  return {
    listModels: (page, options) => get(`${API}/models${pageQuery(page)}`, options),
    getModel: (modelId, options) => get(`${API}/models/${id(modelId)}`, options),
    createModel: (body, options) => postJson(`${API}/models`, body, options),

    registerReference: (modelId, file, profileOptions, options) =>
      postForm(
        `${API}/models/${id(modelId)}/reference`,
        "file",
        file,
        "options",
        profileOptions,
        options,
      ),
    getReference: (modelId, options) => get(`${API}/models/${id(modelId)}/reference`, options),

    submitRun: (modelId, current, config, options) =>
      postForm(`${API}/models/${id(modelId)}/runs`, "current", current, "config", config, options),
    getRun: (runId, options) => get(`${API}/runs/${id(runId)}`, options),
    listRuns: (modelId, page, options) =>
      get(`${API}/models/${id(modelId)}/runs${pageQuery(page)}`, options),
    getRunFeatures: (runId, filter, options) => {
      const query = filter?.drifted === undefined ? "" : `?drifted=${String(filter.drifted)}`;
      return get(`${API}/runs/${id(runId)}/features${query}`, options);
    },

    getFeatureHistory: (modelId, feature, page, options) => {
      const paging = pageQuery(page);
      const query = `?feature=${encodeURIComponent(feature)}${paging ? `&${paging.slice(1)}` : ""}`;
      return get(`${API}/models/${id(modelId)}/feature-history${query}`, options);
    },

    uploadLabels: (runId, labels, config, options) =>
      postForm(`${API}/runs/${id(runId)}/labels`, "labels", labels, "config", config, options),
    getLabels: (runId, options) => get(`${API}/runs/${id(runId)}/labels`, options),
  };
}

function pageQuery(page: PageRequest | undefined): string {
  const params = new URLSearchParams();
  if (page?.page !== undefined) {
    params.set("page", String(page.page));
  }
  if (page?.size !== undefined) {
    params.set("size", String(page.size));
  }
  const query = params.toString();
  return query ? `?${query}` : "";
}

const GATEWAY_STATUSES = new Set([502, 503, 504]);

async function readResponse<T>(response: Response): Promise<T> {
  const contentType = response.headers.get("Content-Type") ?? "";
  const isJson = /^application\/(problem\+)?json\b/i.test(contentType);
  let body: unknown = undefined;
  if (isJson) {
    try {
      body = await response.json();
    } catch {
      throw new UnexpectedResponseError(
        `Response ${String(response.status)} has a JSON content type but is not valid JSON.`,
        response.status,
      );
    }
  }

  if (response.ok) {
    if (!isJson) {
      throw new UnexpectedResponseError(
        `Expected JSON, got '${contentType || "no content type"}' (status ${String(response.status)}).`,
        response.status,
      );
    }
    return body as T;
  }

  const problem = asProblem(body);
  if (problem) {
    throw new ProblemError(response.status, problem, retryAfter(response));
  }
  if (GATEWAY_STATUSES.has(response.status)) {
    throw new UnavailableError(
      `The DriftWatch backend is unavailable (status ${String(response.status)}).`,
      response.status,
    );
  }
  throw new UnexpectedResponseError(
    `Unexpected response: status ${String(response.status)} without a problem body.`,
    response.status,
  );
}

/** `Retry-After` in seconds; only the delay form is used by the backend. */
function retryAfter(response: Response): number | null {
  const value = response.headers.get("Retry-After");
  if (value === null || !/^\d+$/.test(value.trim())) {
    return null;
  }
  return Number(value.trim());
}
