/**
 * Renders the whole app at a URL, against a fake backend that answers from
 * recorded fixtures. Tests describe the backend as a map from request URL to
 * answer, so a page's requests are part of what a test checks.
 */

import { render } from "@testing-library/react";
import { MemoryRouter } from "react-router";
import { App } from "../App.tsx";
import { ApiProvider } from "../api/ApiProvider.tsx";
import { fixture } from "../api/fixtures.ts";
import { createApiClient } from "../api/index.ts";

/** What the fake backend does for one URL. */
export type Answer =
  /**
   * A recorded fixture, by name; or `"refused"`: the connection fails, as
   * when the backend is down.
   */
  | string
  /** A response built by the test (e.g. a modified fixture). */
  | { status: number; body: unknown };

export function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": status >= 400 ? "application/problem+json" : "application/json",
    },
  });
}

/** A copy of a recorded fixture's body, to build variants of it. */
export function fixtureBody(name: string): unknown {
  return structuredClone(fixture(name).body);
}

export interface FakeBackend {
  /** Every requested URL, in order. */
  requests: string[];
  /** Change the answer for a URL from now on. */
  answer(url: string, answer: Answer | (() => Promise<Response>)): void;
}

export function renderApp(
  path: string,
  answers: Record<string, Answer | (() => Promise<Response>)>,
): FakeBackend & ReturnType<typeof render> {
  const table = new Map(Object.entries(answers));
  const requests: string[] = [];

  const fakeFetch = (url: string) => {
    requests.push(url);
    const answer = table.get(url);
    if (answer === undefined) {
      return Promise.reject(new Error(`test backend has no answer for ${url}`));
    }
    if (typeof answer === "function") {
      return answer();
    }
    if (answer === "refused") {
      return Promise.reject(new TypeError("Failed to fetch"));
    }
    const { status, body } = typeof answer === "string" ? fixture(answer) : answer;
    return Promise.resolve(json(status, body));
  };

  const client = createApiClient({ fetch: fakeFetch as unknown as typeof fetch });
  const rendered = render(
    <ApiProvider client={client}>
      <MemoryRouter initialEntries={[path]}>
        <App />
      </MemoryRouter>
    </ApiProvider>,
  );
  return {
    ...rendered,
    requests,
    answer: (url, answer) => {
      table.set(url, answer);
    },
  };
}
