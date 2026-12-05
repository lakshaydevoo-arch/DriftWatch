/**
 * Errors from the API, as typed values.
 *
 * The backend answers every error with an RFC 9457 problem
 * (`application/problem+json`) whose `type` is a stable URN such as
 * `urn:driftwatch:problem:model-not-found`. Code branches on that kind,
 * never on `title` or `detail`, which are for people and may change.
 *
 * Not every failure is a problem response: the backend may be unreachable
 * (the browser cannot connect) or a proxy in front of it may answer instead
 * (the dev server's `502` when the backend is stopped). Those are reported
 * as their own error kinds, so a page can say "backend unavailable" rather
 * than showing a half-understood error.
 */

import type { JsonValue } from "./types.ts";

export const PROBLEM_TYPE_PREFIX = "urn:driftwatch:problem:";

/**
 * Problem kinds the backend can return, its own and the analytics engine's
 * (passed through unchanged). Also the kinds a failed run's `error.type` can
 * carry. Unknown kinds are still accepted (`string & {}`): a newer backend
 * may add one, and the client must not break on it.
 */
export type ProblemKind =
  // backend
  | "invalid-request"
  | "malformed-request-body"
  | "invalid-parameter"
  | "model-not-found"
  | "model-name-taken"
  | "reference-not-found"
  | "reference-required"
  | "run-not-found"
  | "run-not-succeeded"
  | "run-capacity-exceeded"
  | "labels-not-found"
  | "upload-too-large"
  | "empty-upload"
  | "invalid-upload"
  | "analytics-unavailable"
  | "analytics-protocol-error"
  | "internal-error"
  // failed runs only
  | "interrupted"
  // analytics engine, passed through
  | "invalid-csv"
  | "empty-dataset"
  | "unprofilable-dataset"
  | "schema-mismatch"
  | "invalid-options"
  | "invalid-config"
  | "invalid-profile"
  | "duplicate-record-ids"
  | "labels-not-configured"
  | (string & {});

/** An RFC 9457 problem as the backend sends it. */
export interface Problem {
  type: string;
  title: string;
  status: number;
  detail: string | null;
  /** Extension members, e.g. `errors` or `runStatus`. */
  [extension: string]: JsonValue | undefined;
}

/** `urn:driftwatch:problem:model-not-found` -> `model-not-found`; anything else unchanged. */
export function problemKind(type: string): ProblemKind {
  return type.startsWith(PROBLEM_TYPE_PREFIX) ? type.slice(PROBLEM_TYPE_PREFIX.length) : type;
}

/** Base class: catch this to handle every API failure. */
export abstract class ApiError extends Error {
  abstract readonly kind: "problem" | "unavailable" | "unexpected";
}

/** The backend answered with a problem response. */
export class ProblemError extends ApiError {
  readonly kind = "problem";
  readonly status: number;
  readonly problem: Problem;
  readonly problemKind: ProblemKind;
  /** From `Retry-After` (503 responses), in seconds. */
  readonly retryAfterSeconds: number | null;

  constructor(status: number, problem: Problem, retryAfterSeconds: number | null = null) {
    super(`${String(status)} ${problem.title}: ${problem.detail ?? ""}`.trim());
    this.name = "ProblemError";
    this.status = status;
    this.problem = problem;
    this.problemKind = problemKind(problem.type);
    this.retryAfterSeconds = retryAfterSeconds;
  }

  /** Field-level errors of `invalid-request` / `invalid-parameter`, if present. */
  get fieldErrors(): { field: string; message: string }[] {
    const errors = this.problem["errors"];
    if (!Array.isArray(errors)) {
      return [];
    }
    return errors.flatMap((error) =>
      isRecord(error) && typeof error["field"] === "string" && typeof error["message"] === "string"
        ? [{ field: error["field"], message: error["message"] }]
        : [],
    );
  }
}

/**
 * The backend could not be reached: the connection failed, or a proxy
 * answered `502`/`503`/`504` without a problem body.
 */
export class UnavailableError extends ApiError {
  readonly kind = "unavailable";
  /** The gateway's status, or `null` when no response arrived at all. */
  readonly status: number | null;

  constructor(message: string, status: number | null, options?: ErrorOptions) {
    super(message, options);
    this.name = "UnavailableError";
    this.status = status;
  }
}

/** A response the client does not understand (e.g. HTML instead of JSON). */
export class UnexpectedResponseError extends ApiError {
  readonly kind = "unexpected";
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = "UnexpectedResponseError";
    this.status = status;
  }
}

/** True if `error` is a problem response of the given kind. */
export function isProblem(error: unknown, kind: ProblemKind): error is ProblemError {
  return error instanceof ProblemError && error.problemKind === kind;
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** A parsed body is a problem if it has the RFC 9457 members we rely on. */
export function asProblem(body: unknown): Problem | null {
  if (
    isRecord(body) &&
    typeof body["type"] === "string" &&
    typeof body["title"] === "string" &&
    typeof body["status"] === "number"
  ) {
    return {
      ...(body as Record<string, JsonValue>),
      type: body["type"],
      title: body["title"],
      status: body["status"],
      detail: typeof body["detail"] === "string" ? body["detail"] : null,
    };
  }
  return null;
}
