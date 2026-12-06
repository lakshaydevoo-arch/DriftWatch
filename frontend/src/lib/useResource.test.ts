import { act, renderHook, waitFor } from "@testing-library/react";
import { useResource } from "./useResource.ts";

/** A promise the test settles by hand. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe("useResource", () => {
  it("is loading until the request settles, then has the data", async () => {
    const answer = deferred<string>();
    const load = () => answer.promise;
    const { result } = renderHook(() => useResource(load));

    expect(result.current.status).toBe("loading");
    await act(async () => {
      answer.resolve("data");
      await answer.promise;
    });
    expect(result.current).toMatchObject({ status: "success", data: "data" });
  });

  it("reports a failure and loads again on reload", async () => {
    let calls = 0;
    const load = () => {
      calls += 1;
      return calls === 1 ? Promise.reject(new Error("down")) : Promise.resolve("back");
    };
    const { result } = renderHook(() => useResource(load));

    await waitFor(() => {
      expect(result.current.status).toBe("error");
    });
    const failed = result.current;
    if (failed.status !== "error") {
      throw new Error("expected an error");
    }
    expect(failed.error).toEqual(new Error("down"));

    act(() => {
      failed.reload();
    });
    expect(result.current.status).toBe("loading");
    await waitFor(() => {
      expect(result.current).toMatchObject({ status: "success", data: "back" });
    });
  });

  it("never shows a late answer to an earlier request", async () => {
    const first = deferred<string>();
    const second = deferred<string>();
    const loadFirst = () => first.promise;
    const loadSecond = () => second.promise;
    const { result, rerender } = renderHook(({ load }) => useResource(load), {
      initialProps: { load: loadFirst },
    });

    rerender({ load: loadSecond });
    await act(async () => {
      second.resolve("second");
      await second.promise;
    });
    await act(async () => {
      first.resolve("first");
      await first.promise;
    });

    expect(result.current).toMatchObject({ status: "success", data: "second" });
  });

  it("aborts the request when a new one starts or the component unmounts", () => {
    const signals: AbortSignal[] = [];
    const loadA = (signal: AbortSignal) => {
      signals.push(signal);
      return new Promise<never>(() => undefined);
    };
    const loadB = (signal: AbortSignal) => loadA(signal);
    const { rerender, unmount } = renderHook(({ load }) => useResource(load), {
      initialProps: { load: loadA },
    });

    rerender({ load: loadB });
    expect(signals.at(-2)?.aborted).toBe(true);
    expect(signals.at(-1)?.aborted).toBe(false);

    unmount();
    expect(signals.at(-1)?.aborted).toBe(true);
  });

  describe("polling", () => {
    afterEach(() => {
      vi.useRealTimers();
    });

    const poll = { while: (n: number) => n < 3, intervalMs: 1000 };

    it("loads again every interval while the condition holds, keeping the data shown", async () => {
      vi.useFakeTimers();
      let calls = 0;
      const load = () => Promise.resolve(++calls);
      const { result } = renderHook(() => useResource(load, poll));

      await act(() => vi.advanceTimersByTimeAsync(0));
      expect(result.current).toMatchObject({ status: "success", data: 1 });

      await act(() => vi.advanceTimersByTimeAsync(999));
      expect(calls).toBe(1);
      await act(() => vi.advanceTimersByTimeAsync(1));
      expect(result.current).toMatchObject({ status: "success", data: 2 });

      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(result.current).toMatchObject({ status: "success", data: 3 });
      expect(calls).toBe(3);
    });

    it("stops polling when the component unmounts", async () => {
      vi.useFakeTimers();
      let calls = 0;
      const load = () => Promise.resolve(++calls * 0);
      const { unmount } = renderHook(() => useResource(load, poll));

      await act(() => vi.advanceTimersByTimeAsync(0));
      unmount();
      await act(() => vi.advanceTimersByTimeAsync(5000));
      expect(calls).toBe(1);
    });
  });
});
