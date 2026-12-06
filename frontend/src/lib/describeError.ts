import { ProblemError, UnavailableError, UnexpectedResponseError } from "../api/index.ts";

/** What went wrong, in words a user can act on. */
export function describeError(error: unknown): { title: string; detail: string | null } {
  if (error instanceof UnavailableError) {
    return {
      title: "The DriftWatch backend is unavailable.",
      detail: "Check that it is running, then try again.",
    };
  }
  if (error instanceof ProblemError) {
    return { title: error.problem.title, detail: error.problem.detail };
  }
  if (error instanceof UnexpectedResponseError) {
    return {
      title: "The backend sent a response the dashboard does not understand.",
      detail: error.message,
    };
  }
  return {
    title: "Something went wrong.",
    detail: error instanceof Error ? error.message : null,
  };
}
