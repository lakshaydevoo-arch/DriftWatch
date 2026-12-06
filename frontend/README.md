# frontend — monitoring dashboard

**Status:** Milestone 4 complete: models list and detail, run detail with
per-feature results and distribution charts, and run history with drift
trends. Read-only: uploads, labels and performance results are API-only for
now.

React + TypeScript single-page app that talks only to the
[backend](../backend/) REST API. It will show registered models, monitoring
runs, per-feature drift results and reference vs. current distributions.

## Requirements

Node.js 22.22+ or 24.15+ (see `engines` in `package.json`; `.nvmrc` pins 24)
and npm.

## Setup and run

```bash
cd frontend
npm ci            # exact versions from package-lock.json
npm run dev       # http://localhost:5173
```

The dashboard needs the backend for data. Start it first (see
[backend/README.md](../backend/README.md#run), e.g. `./mvnw spring-boot:test-run`
on port 8080).

### How the dashboard reaches the backend

In development, Vite's dev server **proxies** every `/api/...` request to the
backend (`vite.config.ts`). The browser only ever talks to
`localhost:5173`, so the backend needs no CORS configuration. The app calls
relative URLs (`/api/v1/models`), never a hard-coded host.

| Setting                  | Default                 | Meaning                              |
| ------------------------ | ----------------------- | ------------------------------------ |
| `DRIFTWATCH_BACKEND_URL` | `http://localhost:8080` | Where the dev server forwards `/api` |

The container image keeps the same rule: nginx serves the built files and
forwards `/api/` to the backend, on one origin. See
[ARCHITECTURE.md](../ARCHITECTURE.md#10-key-decisions), decision D9.

### Container image

```bash
docker build -t driftwatch-frontend .
docker run --rm -p 8081:8080 -e DRIFTWATCH_BACKEND_URL=http://backend-host:8080 driftwatch-frontend
```

The [`Dockerfile`](Dockerfile) builds the site with `npm ci` and
`npm run build` on Node 24 and copies `dist/` into
`nginx-unprivileged` (Alpine; both base images pinned by digest). nginx runs
as uid 101 on port 8080, with
[`docker/default.conf.template`](docker/default.conf.template):

| Path          | Served                                                                                                                                                                                                                                                                   |
| ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `/api/...`    | Forwarded to `DRIFTWATCH_BACKEND_URL` (scheme, host and port, no path; default `http://backend:8080`). Uploads up to 101 MB are streamed, not buffered; 5 minute timeout. Only `/api/` is forwarded, so the backend's `/actuator` is not reachable through the dashboard |
| `/assets/...` | Built files, with content hashes in their names: cached for a year                                                                                                                                                                                                       |
| `/healthz`    | `ok`, for the image's health check                                                                                                                                                                                                                                       |
| anything else | The file if it exists, else `index.html` (client-side routes such as `/models/{id}/runs` work when opened directly or reloaded); never cached                                                                                                                            |

Every response carries a strict Content-Security-Policy (only the app's own
scripts, styles and API), `X-Content-Type-Options`, `Referrer-Policy` and
`X-Frame-Options`. nginx resolves the backend's host name when it starts, so
the backend's name must resolve by then; `docker-compose.yml` starts the
dashboard only once the backend is healthy.

## Pages

| URL                                         | Page                                                                                                                                                                                                                                                                                                                                                                                                                                                                                              |
| ------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `/` (`?page=2`, ...)                        | Models list, 20 per page. The page number is in the URL (counted from 1), so pages can be bookmarked                                                                                                                                                                                                                                                                                                                                                                                              |
| `/models/{id}`                              | Model detail: configured columns; the current reference (file, rows, inferred type, role and monitoring status of each column, issues, performance baseline); the 10 most recent runs                                                                                                                                                                                                                                                                                                             |
| `/models/{id}/runs` (`?page=2&feature=age`) | Run history, 50 runs per page, oldest on the left in charts: input-feature drift share per run against the dataset-drift share, one feature's drift statistic (PSI or Jensen–Shannon distance) against its effective threshold (by default the model's prediction, so prediction drift over time), and the runs table. Both charts and the table cover the same runs; failed or unfinished runs, and runs without the feature, are gaps                                                           |
| `/runs/{id}` (`?drifted=true`)              | Run detail: status (polled every 2 s while pending or running), summary with input-feature drift and prediction drift side by side, batch issues and engine warnings, and per-feature results (statistic, effective threshold, noise floor, missing rates, flags) with the prediction in its own table, and a chart per feature of the reference vs. current share in each bin or category. "Only drifted" is kept in the URL. A failed run shows the problem kind, message and validation issues |
| anything else                               | Not-found page                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |

Every page has loading, empty and error states. Errors say what failed and
offer a retry; an unreachable backend is reported as such. A model without
reference data, or without runs, is a normal state with a hint, not an error.
On the model page the model, the reference and the runs load in parallel and
fail independently. A malformed or unknown model id shows "no model with this
id", and the same for runs. Runs on the model page link to
their run page. Models and data are created through the API for now; the
dashboard only reads.

Routes use the browser's history (`react-router`), so a server that serves the
built app must answer unknown paths with `index.html`. Vite's dev server and
`vite preview` already do, and so does the container image (below).

## API client

`src/api/` is the only code that talks to the backend:

```ts
import { createApiClient, isProblem } from "./api";

const api = createApiClient(); // relative URLs: same origin (D9)
try {
  const run = await api.getRun(runId);
} catch (error) {
  if (isProblem(error, "run-not-found")) {
    /* show "no such run" */
  }
}
```

| File            | Contents                                                                                                                                                                                                                  |
| --------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `types.ts`      | Response and request types. Backend objects are camelCase; analytics-engine payloads passed through by the backend (run summary and config, per-feature results, join report, metrics, degradation) keep their snake_case |
| `problem.ts`    | Error classes and problem kinds                                                                                                                                                                                           |
| `client.ts`     | `createApiClient()`: one method per endpoint                                                                                                                                                                              |
| `__fixtures__/` | Real responses recorded from a running backend                                                                                                                                                                            |

**Errors.** Every failed call rejects with an `ApiError`, and `kind` says which:

| Class                     | `kind`        | When                                                                                                                                                                                              |
| ------------------------- | ------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ProblemError`            | `problem`     | The backend answered with an RFC 9457 problem. Branch on `problemKind` (e.g. `model-not-found`), never on `title` or `detail`. `fieldErrors` and `retryAfterSeconds` where the backend sends them |
| `UnavailableError`        | `unavailable` | No connection, or a proxy answered `502`/`503`/`504` without a problem body (e.g. the backend is stopped)                                                                                         |
| `UnexpectedResponseError` | `unexpected`  | Anything else the client cannot read, e.g. HTML instead of JSON                                                                                                                                   |

Aborting a call with an `AbortSignal` rejects with the browser's `AbortError`,
unchanged.

Responses are not validated field by field at run time. Instead,
`types.test.ts` checks the types against the recorded fixtures in both
directions: a field in a response but not in `types.ts`, or the reverse,
fails the build (the compiler checks the field lists against the types; the
test checks them against the JSON).

### Re-recording the fixtures

After a backend contract change, start the engine and the backend (see their
READMEs), then:

```bash
python3 frontend/scripts/record-fixtures.py            # default http://localhost:8080
```

It creates a model, a reference, runs (drifted, undrifted, failed) and labels
with seeded synthetic data, and records every response and the main problem
kinds. Ids and timestamps change on each recording; tests do not depend on
them.

## Quality checks

| Command                | What it does                                                                         |
| ---------------------- | ------------------------------------------------------------------------------------ |
| `npm run format:check` | Prettier, no changes (`npm run format` fixes)                                        |
| `npm run lint`         | ESLint with `typescript-eslint` strict, type-aware rules and React hooks rules       |
| `npm run typecheck`    | `tsc` in strict mode (plus `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`) |
| `npm test`             | Vitest + Testing Library in jsdom                                                    |
| `npm run build`        | Type-check and production build to `dist/`                                           |

CI runs all five on Node 22 and 24 (`.github/workflows/frontend.yml`).

## Layout

```text
frontend/
├── index.html
├── package.json, package-lock.json
├── vite.config.ts        dev server, /api proxy, Vitest settings
├── Dockerfile, .dockerignore, docker/default.conf.template  container image (nginx)
├── scripts/record-fixtures.py  records API fixtures from a running backend
├── eslint.config.js
├── tsconfig*.json        app code (src/) and tool config files
└── src/
    ├── main.tsx          mounts <App/> with the router and the API client
    ├── App.tsx           application shell and routes
    ├── index.css
    ├── api/              typed backend client, fixtures (4.2); ApiProvider/useApi
    ├── pages/            one component per route, with its tests
    ├── components/       loading, empty and error states; shared bits
    ├── lib/              useResource (data loading, polling), display formatting
    └── test/             test setup; renderApp (the app against a fake backend)
```

Page tests render the whole app at a URL with `renderApp()`, against a fake
backend that answers each request URL with a recorded fixture (or a variant
of one), so they also check which requests a page makes.

## Dependencies

| Package                                                                           | Purpose                                                                    |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| react, react-dom                                                                  | UI                                                                         |
| react-router                                                                      | URLs for pages (declarative mode: `<Routes>`, links, URL parameters)       |
| typescript (6.0)                                                                  | Static typing. 7.0 is not used yet: `typescript-eslint` supports up to 6.0 |
| vite, @vitejs/plugin-react                                                        | Dev server and build                                                       |
| vitest, jsdom, @testing-library/*                                                 | Unit and component tests                                                   |
| eslint, typescript-eslint, eslint-plugin-react-hooks, eslint-plugin-react-refresh | Linting                                                                    |
| prettier                                                                          | Formatting                                                                 |

Charts are plain SVG (`components/DistributionChart.tsx`,
`components/TrendChart.tsx`), without a charting library: they are grouped bar
charts and simple line charts and nothing more, and the same values are
available as a table under each chart. Numeric charts use one bar pair per
reference quantile bin, equally wide, which is exactly what PSI compares (so the
reference bars are about equally tall by construction); bins are labelled from
the engine's `bin_edges`, or numbered for runs recorded before it returned them.
Categorical charts show at most 30 bars; smaller categories beyond that are
combined into one. Trend charts space runs equally in submission order (they
are batches, not samples of a continuous signal) and get the feature series
from the backend's `feature-history` endpoint, which pages exactly like the run
history, so one request per chart covers a page. Data loading is a small hook
(`lib/useResource.ts`) rather than a data-fetching library: pages only read,
and nothing is shared between them. The hook also polls (the run page uses it
while a run is in progress), keeping the last data on screen between polls.
