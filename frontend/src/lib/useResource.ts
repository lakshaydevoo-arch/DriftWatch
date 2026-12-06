/**
 * Loads data for a page and tracks loading, success and failure.
 *
 * `load` must be stable (wrap it in `useCallback`): a new `load` starts a new
 * request and cancels the previous one, so a slow answer for an old page can
 * never replace the answer for the current one. Requests are also cancelled
 * when the component unmounts.
 *
 * With `poll`, the data is loaded again every `intervalMs` for as long as
 * `poll.while(data)` holds (e.g. while a run is in progress). The last data
 * stays on screen between polls; a failed poll stops polling and shows the
 * error, and `reload` starts again. `poll` must be stable too (a module-level
 * constant).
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

export interface Poll<T> {
  while: (data: T) => boolean;
  intervalMs: number;
}

export function useResource<T>(
  load: (signal: AbortSignal) => Promise<T>,
  poll?: Poll<T>,
): Resource<T> {
  const [attempt, setAttempt] = useState(0);
  const [answer, setAnswer] = useState<Answer<T> | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const fetchOnce = () => {
      load(controller.signal).then(
        (data) => {
          if (controller.signal.aborted) {
            return;
          }
          setAnswer({ load, attempt, settled: { ok: true, data } });
          if (poll?.while(data)) {
            timer = setTimeout(fetchOnce, poll.intervalMs);
          }
        },
        (error: unknown) => {
          if (!controller.signal.aborted) {
            setAnswer({ load, attempt, settled: { ok: false, error } });
          }
        },
      );
    };
    fetchOnce();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [load, attempt, poll]);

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
