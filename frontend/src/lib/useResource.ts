/**
 * Loads data for a page and tracks loading, success and failure.
 *
 * `load` must be stable (wrap it in `useCallback`): a new `load` starts a new
 * request and cancels the previous one, so a slow answer for an old page can
 * never replace the answer for the current one. Requests are also cancelled
 * when the component unmounts.
 */

import { useCallback, useEffect, useState } from "react";

export type Resource<T> =
  | { status: "loading" }
  | { status: "success"; data: T; reload: () => void }
  | { status: "error"; error: unknown; reload: () => void };

type Settled<T> = { ok: true; data: T } | { ok: false; error: unknown };

interface Answer<T> {
  load: (signal: AbortSignal) => Promise<T>;
  attempt: number;
  settled: Settled<T>;
}

export function useResource<T>(load: (signal: AbortSignal) => Promise<T>): Resource<T> {
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<Answer<T> | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    load(controller.signal).then(
      (data) => {
        if (!controller.signal.aborted) {
          setAnswer({ load, attempt, settled: { ok: true, data } });
        }
      },
      (error: unknown) => {
        if (!controller.signal.aborted) {
          setAnswer({ load, attempt, settled: { ok: false, error } });
        }
      },
    );
    return () => {
      controller.abort();
    };
  }, [load, attempt]);

  const reload = useCallback(() => {
    setAttempt((n) => n + 1);
  }, []);

  // An answer counts only if it belongs to the current request; otherwise
  // the current request is still in flight.
  if (answer?.load !== load || answer.attempt !== attempt) {
    return { status: "loading" };
  }
  return answer.settled.ok
    ? { status: "success", data: answer.settled.data, reload }
    : { status: "error", error: answer.settled.error, reload };
}
