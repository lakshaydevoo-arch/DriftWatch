# Development Log

One entry per working session, newest first.

A commit cannot contain its own hash, so each entry's hash is filled in by the
following session's commit (or read with `git log`).

---

## 2026-12-06 — Milestone 5.3 and 5.5: demo data and a public read-only demo — closes #12, #21

**Feature implemented**

- 5.3: `driftwatch_analytics.demo`, run as
  `docker compose exec analytics python -m driftwatch_analytics.demo`. It
  creates two models through the backend's public API, registers their
  references, submits weekly batches, waits for each run and uploads labels:
  - `credit-risk` (binary classification, 12 weeks): stable, then gradual
    covariate drift (age, credit score), a run that fails (prediction column
    missing), concept drift (self-employed applicants default more often
    than the model learned), missing incomes, and two weeks without labels;
  - `delivery-time` (regression, 8 weeks): stable, then an unseen `airport`
    zone with long trips and slower traffic.
  Data comes from the seeded synthetic generator, so every run of the demo
  produces the same files; every displayed number is computed by the
  backend and engine. Models that already exist are skipped.
- 5.5: `deploy/demo/`: Caddy (pinned by digest) in front of the Compose
  stack for a public demo. Automatic HTTPS for `DRIFTWATCH_DEMO_DOMAIN`;
  only `GET` and `HEAD` pass, everything else gets a `403`
  `read-only-demo` problem; HSTS; admin API off; all capabilities dropped
  except binding ports below 1024. `deploy/demo/README.md` is a step-by-step
  guide for an Oracle Cloud Always Free Ampere instance (server, firewalls,
  address, Docker, copying the code with `git archive`, start, seed, check,
  day-to-day commands).
- Smoke test: also runs the demo and checks its models, the 12 credit-risk
  runs (one failed, dataset drift found), and that a second run adds
  nothing. CI also checks that the demo override combines with
  `docker-compose.yml` and that Caddy accepts its configuration.

**Why this design**

- The demo is a module of the analytics package, not a host script: it
  reuses the synthetic generator (as #12 asks), and it runs inside the
  engine container that is already there, so the demo needs nothing
  installed on the host. It talks to the backend through the public API
  only, like any client, with a standard-library HTTP client (no new
  dependency in the engine image).
- The scenarios contain the failure cases a real deployment meets (a
  broken export, missing values, unseen categories, late labels, concept
  drift), so the demo shows how each is reported, not only the happy path.
- Read-only at the gateway instead of a read-only mode in the backend: no
  application code changes, nothing to forget to switch on, and the demo is
  seeded from inside the network, which the gateway does not affect. Real
  authentication remains #16.
- Caddy rather than certbot plus nginx: certificates are obtained and
  renewed by the proxy itself, with one small configuration file.
- Oracle's Always Free instances are ARM64. The images were already built
  and tested on ARM64 (this Mac), and every pinned base image, Caddy's
  included, has an arm64 variant (checked).

**Trade-offs and failure cases**

- Week 1 of `credit-risk` is flagged for degraded recall (0.361 → 0.339)
  although nothing changed: sampling noise against a fixed 5% relative
  tolerance with no confidence intervals (#19). Left visible and explained
  in the README, not hidden by choosing another seed.
- Demo runs are all submitted within seconds, so the run history's date
  axis shows nearly the same time for every run.
- The gateway does no rate limiting; reads are cheap and the data is small.
- Oracle may reclaim Always Free instances that stay idle for 7 days; the
  guide says so and how to avoid it.
- The deployment itself needs the owner's Oracle account and was not done
  here; the kit was tested locally (below).

**Files changed**

- New: `analytics/src/driftwatch_analytics/demo/` (`__init__.py`,
  `__main__.py`, `client.py`, `scenarios.py`), `analytics/tests/demo/`
  (`test_scenarios.py`, `test_main.py`), `deploy/demo/` (`Caddyfile`,
  `compose.demo.yml`, `README.md`)
- Changed: `scripts/docker-smoke-test.sh`, `.github/workflows/images.yml`,
  `.env.example`, `README.md`, `analytics/README.md`, `ARCHITECTURE.md`,
  `CHANGELOG.md`, `DEVELOPMENT_ROADMAP.md`, this log

**Tests executed**

- Analytics: `ruff format --check`, `ruff check`, `mypy` (strict): clean;
  `pytest`: 446 passed (17 new: the scenarios' determinism, columns, labels,
  unique ids, and the drift each week contains; the runner's requests, the
  skip of an existing model, and stopping at a refused upload).
- Mutation checks (reverted, each failed a test): uploading labels for
  failed runs; not skipping an existing model.
- The demo against a fresh Compose stack: both models seeded in about 12
  seconds; drift found where it was put in (credit-risk from week 8,
  dataset drift from week 10; delivery-time from week 5), week 7 failed,
  degradation flagged from week 9 (credit-risk accuracy) and week 5
  (delivery-time).
- Smoke test with the demo checks: passed.
- Deploy kit locally with `DRIFTWATCH_DEMO_DOMAIN=localhost` (Caddy's local
  certificate authority): the app, a deep link and the API over HTTPS (HTTP/2);
  `POST`, `PUT`, `PATCH`, `DELETE`, `OPTIONS` all `403` with the problem
  body, and no model added; HTTP redirected to HTTPS; HSTS and the
  dashboard's CSP present; only Caddy publishes public ports. `caddy
  validate` and the CI configuration check pass.

**Commit hash**

- Recorded in the next entry. 5.2 (previous entry) is `fdd95ab`.

**Remaining work**

- Deploying the demo on Oracle Cloud (the owner, with the guide; I can help
  over SSH once the server exists). 5.4 release v0.1.0 (#13). Open: #14–#20.

---

## 2026-12-06 — Milestone 5.2: Docker Compose — closes #11

**Feature implemented**

- `docker-compose.yml` (project `driftwatch`): PostgreSQL 16.16 (pinned by
  digest, the version the backend's tests use), the analytics engine, the
  backend and the dashboard, built from the 5.1 Dockerfiles. Start-up order
  follows health: the backend waits for a healthy database and engine, the
  dashboard for a healthy backend.
- Only the dashboard publishes a port: `127.0.0.1:8080` by default
  (`DRIFTWATCH_BIND_ADDRESS`, `DRIFTWATCH_PORT`). The backend, engine and
  database are reachable only on the stack's network.
- Data in two named volumes, `db-data` and `datasets`; kept by
  `docker compose down`, deleted by `down --volumes`.
- Hardening: `no-new-privileges` on every container; the three DriftWatch
  containers also drop all Linux capabilities (PostgreSQL's entrypoint
  needs some to switch to its user); `restart: unless-stopped`.
- `.env.example` documents every setting. `POSTGRES_PASSWORD` is required:
  Compose refuses to start without it, with a message naming `.env`.
- `scripts/docker-smoke-test.sh` now drives Compose instead of `docker run`:
  a separate project with its own volumes and generated password, checking
  health, non-root users, that only the dashboard publishes a port, the
  backend's database and engine connections, the dashboard's routing and
  headers, and that a model created before `down` is there after `up`.
  `--no-build` uses images already built. The `images` workflow builds with
  `docker compose build` and runs it.
- README: a quick start (copy `.env.example`, set the password,
  `docker compose up --build --wait`), the everyday commands, and what is
  exposed.
- Fix (separate commit `59ec757`, Refs #10): the dashboard image failed to
  build in CI after 5.1 was pushed. Its Dockerfile copied `public/`, which
  is empty here and therefore not in git; the local builds had the empty
  directory, the clean CI checkout did not. It now copies the allow-listed
  context in one step.

**Why this design**

- No secret defaults: a default database password would end up running in
  someone's deployment. Refusing to start is safer than a known password.
- Localhost binding by default, because the API has no authentication yet
  (#16); exposing it is one explicit setting, documented with that warning.
- The dashboard container is the only entry point (decision D9), so the
  backend's `/actuator` and the engine are not reachable from the host.
- Health-based `depends_on` rather than retry loops: the images already
  have health checks, and nginx must be able to resolve the backend's name
  when it starts.
- The smoke test uses Compose so that CI checks the Compose file itself, not
  a hand-written copy of its wiring.
- Upload size limits stay fixed (100 MB) rather than configurable: the limit
  is set in four places (engine, backend, multipart, nginx) and they must
  agree; one `.env` setting could not change them all consistently.

**Trade-offs and failure cases**

- No resource limits are set; the engine holds whole batches in memory.
  `DRIFTWATCH_RUNS_CONCURRENCY` (default 2) is the lever, documented in
  `.env.example`.
- Changing `POSTGRES_DB`/`POSTGRES_USER` after the first start needs a new
  database volume (PostgreSQL only applies them on initialisation); noted
  in `.env.example`.
- Images are built locally; there is no registry yet (release, 5.4).

**Files changed**

- New: `docker-compose.yml`, `.env.example`
- Changed: `scripts/docker-smoke-test.sh`, `.github/workflows/images.yml`,
  `README.md`, `ARCHITECTURE.md`, `frontend/README.md`, `CHANGELOG.md`,
  `DEVELOPMENT_ROADMAP.md`, this log
- Fix commit: `frontend/Dockerfile`

**Tests executed**

- `docker compose config` with no password: refused with the `.env`
  message; the same from a copied, unedited `.env.example`.
- Full stack up with `--wait`: all four services healthy.
- End to end through `127.0.0.1` and the dashboard: the fixture recorder
  (writing outside the repository) ran its full flow; every status as
  expected (11×200, 3×201, 202, 2×400, 4×404, 3×409, 2×422).
- Restart: `down` then `up`: the model, its three runs, the reference and
  the 7 stored dataset files were all still there.
- The backend port was not reachable from the host; inside the containers,
  `NoNewPrivs` was 1 and the backend's effective capabilities were empty.
- Browser: reloading a deep link (`/models/{id}/runs`) served the page with
  its charts; no console or CSP errors.
- Smoke test: passed. Mutations, each failing it (then reverted): publishing
  the backend's port; removing the database volume (persistence check, 404
  after restart). Its first port check passed without checking anything (a
  shell expansion broke it, and `compose port` prints `:0` for unpublished
  ports); found by the mutation and replaced with `docker port`.
- The CI steps (`docker compose build`, then the smoke test with
  `--no-build`) run from a clean export of the tracked and new files only:
  passed. The 5.1 images were rebuilt the same way after the fix and passed
  too.

**Commit hash**

- Recorded in the next entry. 5.1 (previous entry) is `3d6b2ec`; its fix is
  `59ec757`.

**Remaining work**

- 5.3 seeded demo script (#12), 5.4 release v0.1.0 (#13). Open: #14–#20
  (limitations and later work; #16 authentication before any public
  deployment).

---

## 2026-12-06 — Milestone 5.1: container images — closes #10

**Feature implemented**

- `analytics/Dockerfile`: Python 3.14 slim. The build stage installs the
  runtime dependencies from a new hashed lock (`requirements.lock`,
  `pip install --require-hashes --only-binary=:all:`) and the package into a
  virtual environment; the runtime stage gets only that environment. Runs
  `uvicorn` on 8000 as uid 10001; health check on `/health`.
- `backend/Dockerfile`: Temurin 21 JDK build stage packaging the jar with the
  Maven wrapper (dependencies resolved in their own cached step), extracted
  into Spring Boot layers; Temurin 21 JRE runtime. Runs as uid 10001 on 8080;
  the dataset store is `/var/lib/driftwatch/datasets`, a volume owned by that
  user; health check on `/actuator/health/liveness`.
- `frontend/Dockerfile`: Node 24 build stage (`npm ci`, `npm run build`);
  `nginx-unprivileged` runtime (uid 101, port 8080) with
  `docker/default.conf.template`: `index.html` for client-side routes,
  `/api/` forwarded to `DRIFTWATCH_BACKEND_URL` (uploads streamed, 101 MB,
  5 min timeout), hashed assets cached for a year, `index.html` never cached,
  a strict Content-Security-Policy and other security headers, `/healthz`.
- Every base image is pinned by digest (tag kept beside it for readers);
  `.dockerignore` files allow-list only what each build needs.
- `scripts/docker-smoke-test.sh`: starts the three images with PostgreSQL on
  a private network and checks health, non-root users, the backend's database
  and engine connections, and the dashboard's routing and headers; removes
  everything afterwards.
- CI: a new `images` workflow builds the three images and runs the smoke
  test; the `analytics` workflow checks that `requirements.lock` pins the same
  versions as `requirements-dev.lock`.

**Why this design**

- Multi-stage everywhere: build tools (JDK, Maven, npm, pip, compilers'
  inputs) never reach the runtime images.
- A separate runtime lock with hashes rather than installing from the dev
  lock: the image gets no test or lint tools, and every downloaded file is
  checked. It is resolved with the dev lock as a constraint, so the image runs
  exactly the versions CI tests, and CI fails if the two drift apart.
- The dashboard image forwards `/api/` itself instead of waiting for the
  Compose reverse proxy (5.2): the app only calls relative URLs (decision
  D9), so the image is only usable with something on the same origin
  forwarding `/api`. Putting it in the image keeps one container for the
  dashboard and makes the image testable on its own. Only `/api/` is
  forwarded, so `/actuator` is not exposed through it.
- The backend's health check uses liveness, not readiness, matching the
  existing actuator design: a database outage should not make the container
  unhealthy.
- No registry pushes: publishing images belongs with the release (5.4).

**Trade-offs and failure cases**

- Tests do not run inside the image builds (the backend's need Docker); the
  image builds package code that the per-module workflows test.
- The engine image is about 740 MB (NumPy, pandas, SciPy, scikit-learn);
  backend 543 MB; dashboard 82 MB.
- nginx resolves the backend's host name at start-up and does not start if it
  cannot; Compose (5.2) must start the backend first.
- The analytics build stage fetches `setuptools` (build isolation) without a
  hash, only to build the package's own wheel; it does not reach the runtime.
- The JDK base image has no `curl` or `unzip`, which the Maven wrapper needs:
  the first build failed with a misleading "distribution might be
  compromised" checksum error. The build stage installs both with apt.

**Files changed**

- New: `analytics/Dockerfile`, `analytics/.dockerignore`,
  `analytics/requirements.lock`, `backend/Dockerfile`,
  `backend/.dockerignore`, `frontend/Dockerfile`, `frontend/.dockerignore`,
  `frontend/docker/default.conf.template`, `scripts/docker-smoke-test.sh`,
  `.github/workflows/images.yml`
- Changed: `.github/workflows/analytics.yml` (lock check); `README.md`,
  `analytics/README.md`, `backend/README.md`, `frontend/README.md`,
  `ARCHITECTURE.md`, `CHANGELOG.md`, `DEVELOPMENT_ROADMAP.md`, this log

**Tests executed**

- All three images built locally (Docker 29.9).
- Smoke test: all checks passed (four containers healthy; uids 10001, 10001,
  101; readiness 200; engine reachable from the backend; index, a client-side
  route, the API through the dashboard; `/actuator` not forwarded; CSP
  present).
- Smoke test mutation: a dashboard image without the `index.html` fallback
  failed it.
- Lock check mutation: a runtime lock with a different `numpy` version failed
  it; the real locks pass (25 pins).
- The backend's 21 engine contract tests against the engine container: all
  passed.
- End to end through the dashboard container: the fixture recorder (copied to
  write outside the repository) ran its full flow against nginx → backend →
  engine → PostgreSQL: 26 recordings with the expected statuses, uploads
  stored in the dataset volume as uid 10001. In a browser, the models list
  and a deep link to `/models/{id}/runs?feature=region` loaded with both
  charts and no console or CSP errors.
- No application code changed, so the module test suites were not re-run
  locally; CI runs them on push.

**Commit hash**

- Recorded in the next entry. 4.6b, recorded here as promised in the
  previous entry, is `8b472bf`.

**Remaining work**

- 5.2 Compose and `.env.example` (#11), 5.3 demo script (#12), 5.4 release
  (#13). Open: #20.

---

## 2026-12-06 — Milestone 4.6: run history and drift over time — closes #9

Two commits: 4.6a (backend, `d8701bf`) and 4.6b (dashboard, this entry's
commit). With them, Milestone 4 is complete.

**Feature implemented**

- 4.6a, backend: `GET /api/v1/models/{id}/feature-history?feature=&page=&size=`
  returns one feature across a model's runs. It pages through exactly the
  same runs, in the same order, as `GET /api/v1/models/{id}/runs`; each item
  is `{runId, status, createdAt, result}`, where `result` is that feature's
  stored per-feature result without the per-bin and per-category arrays, or
  `null` (run not succeeded, or feature not monitored in it). PostgreSQL
  extracts the one feature from the `JSONB` result and drops the arrays.
- 4.6a, backend: a missing required query parameter is now an
  `invalid-parameter` problem with a field error, instead of Spring's untyped
  default (found by the new endpoint's tests; no endpoint had a required
  query parameter before).
- 4.6b, dashboard: `/models/{id}/runs` (`?page=&feature=`), 50 runs a page:
  - input drift: drift share per run against the run's dataset-drift share,
    dataset-drift runs filled red;
  - one feature's statistic (PSI or Jensen–Shannon distance) per run against
    its effective threshold. The feature list is the reference's monitored
    columns with the prediction first and selected by default, so prediction
    drift over time is the default trend;
  - the runs table (now a shared component, also used by the model page),
    with "Newer"/"Older" paging that keeps the chosen feature.
  The model page links to it ("Run history and trends").
- `TrendChart` (plain SVG): equally spaced runs, gaps where a run has no
  value, threshold as a dashed line, drifted points filled, a tooltip per
  point. `lib/trend.ts` builds the points; `lib/paging.ts` is the shared
  `?page=` parser.
- Client: `getFeatureHistory`; types `FeatureHistory`, `FeatureTrendResult`
  and the trend drift types; the recorder records two feature histories.

**Why this design**

- A backend endpoint rather than one `/runs/{id}/features` request per run:
  a page of 50 runs would be 50 requests, each carrying every feature with
  its distributions. One SQL query returns one feature, statistics only.
- Aligned paging: the feature history counts every run, not only succeeded
  ones, so page *n* of the runs and of a feature's history are the same runs.
  The charts and the table on a page therefore always describe the same
  runs, and failed runs appear as gaps instead of silently disappearing.
- Prediction drift over time is the prediction column's feature trend, not a
  separate chart: it is the same statistic, and the engine reports it the
  same way.
- Runs equally spaced rather than on a time axis: runs are batches submitted
  whenever; a time axis would crowd runs submitted close together.

**Trade-offs and failure cases**

- A feature name that no run has gives a page of `null` results (200), not a
  404: names come from the reference, which can change between runs.
- When runs are submitted minutes apart, the three axis dates look alike;
  real runs are usually days apart.
- The dashboard stays read-only: uploads, labels and performance results are
  API-only. Not part of Milestone 4's tasks; noted in the READMEs.

**Files changed**

- 4.6a: `backend/.../run/RunQueries.java`, `RunController.java`,
  `FeatureHistoryResponse.java` (new), `common/ApiExceptionHandler.java`,
  `RunResultsApiTest.java`; `backend/README.md`; `CHANGELOG.md`,
  `DEVELOPMENT_ROADMAP.md`
- 4.6b: `frontend/src/`: new `pages/RunHistoryPage.tsx`,
  `components/TrendChart.tsx`, `components/RunsTable.tsx`, `lib/trend.ts`,
  `lib/paging.ts` and tests; `App.tsx`, `api/client.ts`, `api/types.ts`,
  `pages/ModelDetailPage.tsx`, `pages/ModelsPage.tsx`, `index.css` and
  tests; `scripts/record-fixtures.py`; `api/__fixtures__/` re-recorded (two
  new). Docs: `README.md`, `frontend/README.md`, `DEVELOPMENT_ROADMAP.md`,
  `CHANGELOG.md`, this log

**Tests executed**

- Backend: `./mvnw verify` from a clean build: 236 passed, 21 skipped (the
  engine contract tests, which need a live engine; they ran against one in
  4.5 and run in CI). 6 new API tests: paging and order identical to the run
  history on every page, arrays dropped (numeric and categorical), a feature
  without drift statistics, runs without the feature and an unknown name,
  invalid parameters, unknown model.
- Backend mutation checks (reverted, each failed a test): `bin_edges` not
  dropped; the history ordered oldest first.
- Dashboard: `format:check`, `lint`, `typecheck`: clean; `npm test`: 144
  passed (115 before, plus 12 history page, 3 chart, 12 trend logic of
  which 8 are axis rounding cases, 1 client, 1 contract); `npm run build`:
  succeeded.
- Dashboard mutation checks (reverted, each failed a test): points newest
  first; the line not broken at gaps; the "Newer" link keeping `page=1`; the
  prediction not sorted first. A fifth, removing the explicit "prediction by
  default" lookup, failed nothing: it was redundant with the sorting, so it
  was removed.
- Live, in a browser against the real backend and engine, with eight weekly
  batches drifting gradually plus the recorder's runs: drift share rising
  from 0 to 100%, the failed run as a gap, prediction PSI crossing its
  threshold from week 4, switching to `region` (URL updated, JS distance
  chart), the model page link. No console errors.
- Found and fixed during the work: the first live recording showed the
  feature history oldest first. The cause was a stale backend build left by
  a mutation check (the source was restored with an older timestamp, so
  Maven kept the mutated class); the committed code was right. Rebuilt clean,
  re-recorded, and re-ran the full backend suite from a clean build.

**Commit hash**

- 4.6a is `d8701bf`; 4.6b to be recorded in the next entry. The previous
  entry (4.5) is `96e72ae` (engine part `6b4050a`).

**Remaining work**

- Milestone 5: Dockerfiles (#10), Compose with a reverse proxy that serves
  `index.html` for client-side routes (#11), demo script (#12), release
  (#13). Open: #20 (categorical payload bound).

---

## 2026-12-06 — Milestone 4.5: distribution charts — closes #8

**Feature implemented**

- Engine (`drift/models.py`, `drift/numeric.py`): `NumericDriftResult` has
  `bin_edges`, the reference profile's interior quantile edges (`n_bins - 1`,
  at most 99). A validator checks the edge and proportion counts against
  `n_bins`. The backend stores and returns engine results unchanged, so it
  needed no change.
- Dashboard: a "Chart" button on each evaluated feature of the run page opens
  a grouped bar chart of the reference vs. current share of rows per bucket,
  with a legend and the values as a table under it.
  - Numeric: one bar pair per reference quantile bin, labelled from the edges
    (`≤ 24.94`, `24.94 – 29.72`, …, `> 55.26`). Runs recorded before the edges
    existed get numbered bins and a note.
  - Categorical: one bar pair per category; the engine's "other categories"
    bucket is named; categories not in the reference are marked. More than
    30 categories: the 29 largest are kept in order and the rest combined.
- `lib/distribution.ts`: the bucket logic, as pure functions.
- The API fixtures were re-recorded (they now contain `bin_edges`), and the
  tests read ids, names and times from the recordings instead of repeating
  them, so the next re-recording does not break them.

**Why this design**

- The issue expected per-bin current counts to be missing. They are not: the
  results already had both proportions per bin and the category labels. Only
  the numeric edges were missing, and those are fixed per reference, so
  returning them with each result is the smallest change and keeps each
  result self-describing (no join with the stored profile at read time).
- Bars of equal width per bin, not a value-axis histogram: the chart shows
  exactly what PSI compared. Quantile bins have unequal widths and open outer
  bins, so a value axis would need invented bounds for the outer bins.
- Plain SVG, no charting library: the charts are grouped bars and nothing
  else; a library would add a dependency for a few dozen lines.
- Charts open on request: a run may have many features, and most readers
  look at the drifted ones.

**Trade-offs and failure cases**

- Older stored runs have no edges; their bins are numbered (tested, but not
  seen live: the live database was fresh).
- The engine's categorical arrays are not bounded by the number of unseen
  categories. The chart caps what it draws, but the stored payload does not:
  opened as #20.

**Files changed**

- `analytics/`: `drift/models.py`, `drift/numeric.py`,
  `tests/drift/test_numeric.py`, `README.md`
- `frontend/src/`: new `lib/distribution.ts` (+ test),
  `components/DistributionChart.tsx`; `pages/FeatureResultsSection.tsx`,
  `api/types.ts`, `api/types.test.ts`, `index.css`; tests now read ids from
  fixtures (`api/client.test.ts`, `pages/*.test.tsx`); `api/__fixtures__/`
  re-recorded
- Docs: `frontend/README.md`, `DEVELOPMENT_ROADMAP.md` (also #20),
  `CHANGELOG.md`, this log

**Tests executed**

- Engine: `ruff check`, `ruff format`, `mypy`: clean; `pytest`: 429 passed
  (2 new: inconsistent edges or proportions are rejected; edges equal the
  profile's).
- Backend contract tests against the changed engine
  (`-Dtest='*EngineContractTest'`): 21 passed.
- Dashboard: `format:check`, `lint`, `typecheck`: clean; `npm test`: 115
  passed (99 before, plus 12 bucket logic, 4 chart on the run page);
  `npm run build`: succeeded.
- Mutation checks (reverted, each failed a test): the last bin labelled with
  the wrong edge; new categories not marked; the 30-bar cap removed; charts
  always open.
- Live, in a browser against the real backend and engine: the drifted run's
  `age` chart (flat 10% reference bars, current mass in the top bins, labels
  from the recorded edges) and a batch with three new regions (marked with
  `*`, reference mass moved). No console errors.

**Commit hash**

- Two commits: the engine change, then the dashboard (this entry). The
  previous entry (4.4) is `5112faa`.

**Remaining work**

- 4.6 run history / drift over time (#9). #20 (engine payload bound) when
  convenient.

---

## 2026-12-06 — Milestone 4.4: run detail — closes #7

**Feature implemented**

- `/runs/:runId`: the run's file, status, timing, rows and engine version,
  with a breadcrumb to its model (by name, or "Model" if the model cannot be
  loaded).
- Status is polled every 2 s while the run is `PENDING` or `RUNNING`; the
  page says it updates by itself and switches to the results when the run
  finishes. A failed poll stops polling and shows the error with a retry.
- Summary: two cards, input features (dataset drift, "n of m evaluated
  features drifted", the dataset-drift share from the run's config, counts of
  features with too little data or quality flags) and prediction (prediction
  drift, or why it is not determined). Batch issues and engine warnings below.
- Per-feature results from `/runs/{id}/features`: the prediction in its own
  table, input features in another; per column the type, result (drifted, no
  drift, or too little data with the valid count), statistic (PSI or
  Jensen–Shannon distance) and value, effective threshold (marked when the
  noise floor raised it), noise floor, missing rate reference → current, and
  flags (invalid values with their rate, missing-rate change, constant in
  reference, unseen categories with the count and names, categorical
  warnings). "Only drifted" filters on the backend and is kept in the URL
  (`?drifted=true`).
- Failed runs: the problem kind (e.g. `schema-mismatch`), the message and,
  when the details are validation issues, the list of them. No feature
  request is made.
- Unknown or malformed run ids show "no run with this id".
- The model page's recent runs now link to their run pages.
- `useResource` takes an optional `poll` (`while`, `intervalMs`); the last data
  stays on screen between polls.

**Why this design**

- Polling extends the existing hook (about 15 lines) instead of bringing in a
  data-fetching library: one page polls one resource, and the hook's
  stale-answer and abort guarantees carry over.
- Prediction drift is kept out of the input-feature table and counts, as the
  engine does (`dataset_drift` covers inputs only).
- The table shows the effective threshold next to the noise floor, so a "no
  drift" on a small batch can be read correctly: the bar was raised.
- The filter uses the backend's `drifted` parameter rather than filtering in
  the browser, so the counts shown ("2 of 3 drifted") are the backend's.

**Trade-offs and failure cases**

- Polling runs only while the page is open, and every 2 s regardless of how
  long the run has been going; fine for one viewer of one run.
- "Unseen categories" lists the names the engine reported, which it caps
  (`max_reported_unseen`); a "…" marks more.

**Files changed**

- `frontend/src/`: new `pages/RunPage.tsx`, `pages/FeatureResultsSection.tsx`,
  `pages/RunPage.test.tsx`; `App.tsx` (route), `pages/ModelDetailPage.tsx`
  (run links) and its test, `lib/useResource.ts` (polling) and its test,
  `lib/format.ts` (flags, durations) and its test, `index.css`
- Docs: `frontend/README.md`, `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, this
  log

**Tests executed**

- `npm run format:check`, `lint`, `typecheck`: clean. `npm test`: 99 passed
  (78 before, plus 15 run page, 2 polling, 4 duration). `npm run build`:
  succeeded.
- Polling is tested with fake timers: pending → running → succeeded, then no
  further requests; a failed poll stops polling and retry resumes it; unmount
  stops it.
- Mutation checks (reverted, each failed a test): polling stopped at
  `RUNNING`; the filter not sent to the backend; the prediction mixed into
  the input table; the poll timer not cleared on unmount.
- Live, in a browser against the real backend and engine: a drifted run
  (values match the API), the "only drifted" filter, a 20-row batch (too
  little data everywhere; this found the summary saying "0 of 0 evaluated
  features drifted", now "no input feature had enough data", with a test), a
  batch with 40% missing ages and three unseen regions (flags shown), a
  failed run, an unknown id, and polling: a 600,000-row batch showed
  "Running", was polled again 2 s later and switched to its results, with
  two run requests in all. No script errors in the console.

**Commit hash**

- To be recorded in the next entry (see `git log`). The previous entry (4.3)
  is `4986402`.

**Remaining work**

- 4.5 distribution charts (#8): first add bin edges (numeric) to the
  per-feature API, then choose a charting library.
- 4.6 run history / drift over time (#9).

---

## 2026-12-06 — Milestone 4.3: models list and model detail — closes #6

**Feature implemented**

- Routing with `react-router` (declarative mode): `/` models list,
  `/models/:modelId` model detail, a not-found page for anything else. The
  header title links home.
- Models list: 20 per page, page number in the URL (`?page=2`, counted from
  1; anything that is not a positive integer is page 1), Previous/Next links,
  name, task, configured columns and creation time per model; "no models
  yet" and "no page N" states.
- Model detail: configured columns; the current reference (file, size, rows,
  registration time, engine version; each column's inferred type, role and
  whether it is monitored, with the exclusion reason in words; validation
  issues; performance baseline metrics, or why there is none); the 10 most
  recent runs (status, file, rows, drifted features "n of m", dataset and
  prediction drift, the error message of failed runs, "in progress" for
  pending ones) with a Refresh button.
- `lib/useResource.ts`: loads data for a page, with loading/success/error
  states and retry; aborts the request when its inputs change or the page
  unmounts, and never shows a late answer to an earlier request.
- `ApiProvider`/`useApi()`: one client for the app, a fake-backed one in tests.
- Shared loading, empty and error components; `describeError` turns each
  `ApiError` kind into a message (unavailable backend, the backend's own
  problem title and detail, unreadable response).

**Why this design**

- A URL per page (react-router) rather than in-memory view state: models and
  pages can be bookmarked and linked, and the back button works. This adds
  one runtime dependency.
- A small hook instead of a data-fetching library (TanStack Query, SWR): the
  pages only read, and nothing is shared between them yet. 4.4 needs polling
  for running runs; that is the point to revisit it.
- On the model page the model, reference and runs load in parallel and fail
  independently, so a failed runs list does not hide the reference.
- "No reference yet" (`reference-not-found`) is a normal state of a new model,
  not an error. A malformed id (`invalid-parameter`) is shown like an unknown
  one: the user cannot fix it by retrying.
- Read-only: models, references and runs are still created through the API.
  The issue asks for the list and detail only; forms are not in scope.
- Runs are not linked yet: the run page arrives with 4.4, and a link to
  nothing would be worse than none.

**Trade-offs and failure cases**

- History routing means the server must answer unknown paths with
  `index.html` (Vite does; the Compose proxy must too, noted in D9).
- Runs in progress do not update by themselves; Refresh reloads them.
- Times are shown in the viewer's locale and time zone; the exact instant is
  in each `<time datetime>`.

**Files changed**

- `frontend/src/`: `App.tsx`, `main.tsx`, `index.css`, `App.test.tsx`;
  new `api/ApiProvider.tsx`, `api/apiContext.ts`, `pages/` (two pages and
  their tests), `components/` (`status.tsx`, `OptionalColumn.tsx`),
  `lib/` (`useResource.ts`, `format.ts`, `describeError.ts` and tests),
  `test/renderApp.tsx`
- `frontend/package.json`, `package-lock.json`: `react-router`
- Docs: `frontend/README.md` (pages, layout, dependencies),
  `ARCHITECTURE.md` (D9 note), `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, this
  log

**Tests executed**

- `npm run format:check`, `lint`, `typecheck`: clean. `npm test`: 78 passed
  (the 41 from 4.2, plus 13 model detail, 11 models list, 4 `useResource`, 8
  formatting and errors, 1 app). `npm run build`: succeeded.
- Page tests render the whole app against a fake backend serving the
  recorded fixtures, and check the requests each page makes.
- Mutation checks (reverted, each failed a test): the exclusion wording
  changed; `reference-not-found` no longer treated as "no reference"; the
  stale-answer guards in `useResource` removed.
- Live, in a browser through the Vite proxy against the real backend and
  engine, seeded with the recorder's data (written to a scratch folder, not
  the fixtures): the list, a model with reference and runs (drifted,
  undrifted, failed), a model without reference or runs, an unknown id, a
  malformed id (this found that it showed an error with a useless retry;
  fixed and tested), an unknown URL, and the "backend unavailable" state with
  the backend stopped. No script errors in the console.

**Commit hash**

- To be recorded in the next entry (see `git log`). The previous entry (4.2)
  is `9375830`.

**Remaining work**

- 4.4 run detail (#7): per-feature table, flags, warnings; link runs to it
  from the model page; decide on polling for running runs.
- 4.5 (#8) still needs bin edges in the per-feature API first; 4.6 (#9).

---

## 2026-12-05 — Milestone 4.2: typed API client — closes #5

**Feature implemented**

- `frontend/src/api/types.ts`: types for models, pages, references (columns,
  baseline), runs (result, error), per-feature results (numeric and
  categorical drift, discriminated by `kind`), labels (join report, metrics,
  degradation, config), and the optional request options.
- `problem.ts`: `ApiError` with three subclasses, discriminated by `kind`:
  `ProblemError` (RFC 9457 problem; `problemKind`, `fieldErrors`,
  `retryAfterSeconds`), `UnavailableError` (no connection, or a gateway
  `502`/`503`/`504` without a problem body), `UnexpectedResponseError`.
  `ProblemKind` lists the backend's, the engine's and failed runs' kinds and
  still accepts unknown ones.
- `client.ts`: `createApiClient({ baseUrl?, fetch? })` with one method per
  endpoint (12), relative URLs by default (D9), multipart uploads with
  optional JSON options/config parts, abort signals.
- `scripts/record-fixtures.py` (standard library only) and 24 fixtures
  recorded from the real backend and engine: every response type and 11
  problem kinds.

**Why this design**

- Engine payloads keep snake_case in the types because the backend passes
  them through unchanged (D7); renaming them in the client would mean two
  names for one field across docs, engine and dashboard.
- No run-time schema library: `types.test.ts` lists each type's fields with a
  helper the compiler checks against the type (none missing, none extra),
  and the test checks the same lists against the recorded JSON. A contract
  change that is not mirrored in `types.ts` fails CI. Cheaper than validating
  every response in the browser, at the cost of not catching a backend that
  is newer than the dashboard at run time.
- Errors are classes with a `kind` instead of result objects, so pages can
  use ordinary `try`/`catch` (and later data-fetching libraries) and still
  handle every case.

**Trade-offs and failure cases**

- Fixtures are a snapshot: re-record them after a backend contract change
  (README explains how). They hold synthetic data only.
- Per-feature results carry bin *proportions* but not bin *edges* (those are
  in the stored profile, which the API does not return). The histograms in
  4.5 need the edges, so 4.5 has to add them to the backend's response first.

**Files changed**

- `frontend/src/api/`: `types.ts`, `problem.ts`, `client.ts`, `index.ts`,
  `fixtures.ts`, `types.test.ts`, `client.test.ts`, `__fixtures__/*.json`
  (24)
- `frontend/scripts/record-fixtures.py`
- Docs: `frontend/README.md` (API client, errors, re-recording),
  `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, this log

**Tests executed**

- `npm run format:check`, `lint`, `typecheck`: clean. `npm test`: 41 passed
  (6 contract, 34 client, 1 app). `npm run build`: succeeded.
- Mutation checks (reverted): a field added to `Model` fails the type check;
  a field added to a fixture fails `types.test.ts`.
- Live, in a browser through the Vite proxy against the real backend and
  engine: list/get/create models, reference, run history, drifted features,
  labels, a multipart run upload, and `model-not-found`, `invalid-request`
  (field errors), `labels-not-found` and `run-not-succeeded` as typed
  problems. With the backend stopped, the proxy's `502` became
  `UnavailableError`. This also closes 4.1's open point (round trip through
  the proxy).
- `ruff check` and `ruff format` on the recorder script.

**Commit hash**

- To be recorded in the next entry (see `git log`). The previous entry
  (4.1) is `8143343`.

**Remaining work**

- 4.3 models list and model detail (#6), then 4.4–4.6 (#7–#9). 4.5 needs bin
  edges in the per-feature API first.

---

## 2026-12-05 — Milestone 4.1: dashboard scaffold — closes #4

**Feature implemented**

- `frontend/`: Vite + React 19 + TypeScript 6.0 in strict mode (with
  `noUncheckedIndexedAccess` and `exactOptionalPropertyTypes`), ESLint
  (`typescript-eslint` strict type-checked rules, React hooks rules),
  Prettier, Vitest with Testing Library in jsdom, `package-lock.json`.
- An application shell (header and main area) with one component test.
- `.github/workflows/frontend.yml`: format check, lint, type check, tests
  and build on Node 22 and 24, `npm ci`, actions pinned to commit SHAs.
- Decision D9: the dashboard reaches the backend on one origin. Vite's dev
  server proxies `/api` to the backend (`DRIFTWATCH_BACKEND_URL`, default
  `http://localhost:8080`); Compose will use a reverse proxy the same way.

**Why this design**

- A same-origin proxy instead of CORS: nothing to configure on the backend,
  no allowed-origin list to keep correct, and the app uses relative URLs, so
  the same build runs in development and in a container.
- TypeScript 6.0, not 7.0: `typescript-eslint` 8.74 supports TypeScript up to
  6.0, and type-aware linting is worth more than the newest compiler today.
- Node 22.22+ or 24.15+: the lowest versions every tool supports (jsdom and
  Vitest set the floor).

**Trade-offs and failure cases**

- The proxy only exists in `npm run dev`. `npm run preview` serves the build
  without it, so API calls there fail until Compose provides the reverse
  proxy (Milestone 5).
- With the backend stopped, proxied calls return `502` from the dev server;
  the API client (4.2) has to treat that as "backend unavailable", not as a
  problem detail.

**Files changed**

- `frontend/`: `package.json`, `package-lock.json`, `.nvmrc`,
  `.prettierrc.json`, `.prettierignore`, `index.html`, `vite.config.ts`,
  `eslint.config.js`, `tsconfig.json`, `tsconfig.app.json`,
  `tsconfig.node.json`, `src/main.tsx`, `src/App.tsx`, `src/App.test.tsx`,
  `src/index.css`, `src/test/setup.ts`, `README.md`
- `.github/workflows/frontend.yml`
- Docs: `README.md` (badge, status, prerequisites), `ARCHITECTURE.md` (D9),
  `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, this log

**Tests executed**

- `npm run format:check`, `npm run lint`, `npm run typecheck`: clean.
- `npm test`: 1 passed.
- `npm run build`: succeeded.
- Lint and type check fail as expected on a temporary file using `any`
  (removed), so the checks are really active.
- `npm run dev`: the page is served on port 5173 and `/api/v1/models` is
  forwarded to port 8080. The backend was not running (Docker was not
  available), so the proxy returned `502`; a full round trip through the
  proxy is not yet verified.

**Commit hash**

- To be recorded in the next entry (see `git log`). The previous entry
  (3.4b) is `9b0a21c`.

**Remaining work**

- 4.2 typed API client (#5), then 4.3–4.6 (#6–#9).

---

## 2026-11-27 — Milestone 3.4b: baseline and degradation in the API — closes #3

Milestone 3 is complete with this entry.

**Feature implemented**

- `run_labels.degradation` (Flyway V7, `null` for older uploads): the
  engine's comparison with the baseline, stored and returned by the labels
  API. A response without a valid `degradation` (`status`) is `502`.
- `ReferenceResponse.performanceBaseline`: the model's metrics on its
  reference data and the rules used, straight from the stored profile
  (`null` when the reference has no prediction and target).
- README status updated: Milestones 1–3 complete.

**Why this design**

- Same as metrics (D7): engine payloads stored as returned, per upload, so a
  later dashboard can show exactly what was flagged and why.

**Trade-offs and failure cases**

- Existing references registered before 3.4a have no baseline; re-register
  them (with validation data) to get degradation flags.

**Files changed**

- `backend/src/main/resources/db/migration/V7__add_label_degradation.sql`
- `labels/`: `RunLabels`, `LabelService`, `LabelsResponse`;
  `analytics/AnalyticsClient`, `PerformanceResult`;
  `reference/ReferenceResponse`
- Tests: `labels/LabelsApiTest` (+1 and degradation returned),
  `labels/LabelsEngineContractTest` (real degradation),
  `reference/ReferenceApiTest` (+2), `run/PredictionDriftEngineContractTest`
  (real baseline), `DatabaseSchemaTest`
- Docs: `backend/README.md`, `README.md`, `ARCHITECTURE.md`,
  `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, this log

**Tests executed**

- `./mvnw verify`: 209 passed, 21 skipped (engine-contract, gated), Spotless
  clean.
- With a locally started real engine, full suite in reverse order: 230
  passed, 0 skipped.

**Commit hash**

- To be recorded in the next entry (see `git log`).

**Remaining work**

- Milestone 4 (dashboard): #4–#9. Not started; waiting for the maintainer.

---

## 2026-11-27 — Milestone 3.4a: baseline and degradation (engine) — #3

**Feature implemented**

- `performance.reference_baseline`: when the reference has a task type,
  prediction and target, profiling scores the model on the reference and
  stores `performance_baseline` (config + metrics) in the profile. Optional
  in the model, so older profiles still load.
- `ProfileOptions.performance` (a `PerformanceConfig`) sets the baseline's
  rules; `PerformanceConfig.degradation_tolerance` (default 0.05) added.
- `performance.compare_to_baseline`, returned as `degradation` by
  `/v1/performance`: per-metric baseline, current, relative change (positive
  = worse; lower-is-better for MAE/RMSE), degraded flag, and an overall flag.
  Statuses `compared`, `no_baseline`, `not_comparable` (with reason).
- Without a `config`, `/v1/performance` now uses the baseline's config so
  both sides follow the same rules.

**Why this design**

- *Relative tolerance* is the rule already written in design §6; the sign
  convention makes "positive = worse" hold for every metric.
- *Not comparable rather than wrong:* a different threshold or positive class
  changes what a metric measures, so the comparison is refused with a reason
  instead of producing a flag.
- *Baseline of 0 / undefined:* a relative change is undefined; reported, not
  guessed. (Agreed with the maintainer's "do everything until step 4"
  instruction; the tolerance default came from the design.)

**Trade-offs and failure cases**

- No confidence intervals (#19): on small joined subsets a 5% change can be
  sampling noise.
- A training-data reference gives an optimistic baseline; documented.
- Strict `>`: exactly the tolerance is not degraded (tested with values that
  are exact in binary floating point).

**Files changed**

- `analytics/src/driftwatch_analytics/performance/baseline.py`,
  `degradation.py` (new); `metrics.py`, `__init__.py`;
  `profiling/models.py`; `api/profile.py`, `api/performance.py`
- Tests: `tests/performance/test_degradation.py` (13),
  `tests/test_performance_api.py` (+6), `tests/test_real_data_performance.py`
  (+1: breast cancer with 30% flipped labels is flagged)
- Docs: `analytics/README.md`, `ML_MONITORING_DESIGN.md` §6,
  `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, this log

**Tests executed**

- `pytest`: 427 passed; ruff and strict mypy clean.

**Commit hash**

- `287e3a1`

**Remaining work**

- 3.4b: backend stores the degradation with each labels upload and shows the
  baseline with the reference (closes #3).

---

## 2026-11-27 — Milestone 3.3b: metrics stored with labels (backend) — closes #2

**Feature implemented**

- Labels upload accepts an optional JSON `config` (`PerformanceConfig`),
  passed to the engine; a non-object is `400 invalid-parameter`, bad content
  is the engine's `422 invalid-config`.
- `run_labels` stores the engine's `metrics` and applied `config` (Flyway V6;
  both or neither, so pre-V6 uploads stay `null`), and the API returns them.
- `AnalyticsClient.performance` sends the config and requires `metrics` and
  `config` in the response; `LabelService` also checks the metrics shape
  (`status`, `metrics`), else `502`.

**Why this design**

- Metrics are stored with the upload that produced them, exactly as the
  engine returned them (ARCHITECTURE D7): a corrected labels file or a
  different positive label gives a new upload with its own metrics, and the
  history stays auditable.

**Trade-offs and failure cases**

- Changing `positive_label` means uploading the labels again.
- No degradation flags yet: they need the reference baseline (#3).

**Files changed**

- `backend/src/main/resources/db/migration/V6__add_label_metrics.sql`
- `labels/`: `RunLabels`, `LabelService`, `LabelsController`, `LabelsResponse`;
  `analytics/AnalyticsClient`, `PerformanceResult`
- Tests: `labels/LabelsApiTest` (+3: config passed, malformed config, missing
  metrics), `labels/LabelsSchemaTest` (+1), `labels/LabelsEngineContractTest`
  (metrics from the real engine), `DatabaseSchemaTest`
- Docs: `backend/README.md`, `ARCHITECTURE.md`, `DEVELOPMENT_ROADMAP.md`,
  `CHANGELOG.md`, this log

**Tests executed**

- `./mvnw verify`: 206 passed, 21 skipped (engine-contract tests, gated),
  Spotless clean.
- With a locally started real engine, full suite in reverse order: 227
  passed, 0 skipped; the contract test checks metrics on 149 joined rows
  (status, positive class, all five binary metrics, applied config).

**Commit hash**

- `71c004c`

**Remaining work**

- 3.4 (#3): reference performance baseline and degradation flags.

---

## 2026-11-27 — Milestone 3.3a: performance metrics (engine) — #2

**Feature implemented**

- `performance.compute_metrics` on the joined rows, in `/v1/performance`:
  binary (accuracy, precision, recall, F1, ROC AUC for probabilities),
  multiclass (accuracy, macro F1, weighted F1), regression (MAE, RMSE, R²).
- `PerformanceConfig`: `min_evaluated` (30), `probability_threshold` (0.5),
  `positive_label`. Response: `status` (`evaluated`, `insufficient_data`,
  `unavailable` with `reason`), counts of evaluated / missing / invalid
  predictions, `metrics`, `notes`; the applied config is echoed.
- Positive class policy (chosen by the maintainer): true for boolean labels;
  otherwise `positive_label` is required and, without it, only accuracy is
  reported. Undefined metrics are `null`, never 0.
- `DatasetSchema.task_type` is now recorded in profiles (defaults to `null`
  for older profiles, which then give `unavailable` metrics).
- **Bug found and fixed while testing:** the *target* column kept its plain
  inferred type, so a regression target such as `1.0, 3.0` became an
  integer-coded category and regression metrics were unavailable. The target
  is now typed by the task, like the prediction (override still wins).
- `scikit-learn` moved from a dev to a runtime dependency (lock unchanged:
  same pinned versions).

**Why this design**

- Metrics only where they mean something: a minimum row count, explicit
  positive class, and `null` for undefined values, so the dashboard never
  shows a confident-looking 0.0 that is really "cannot be computed".
- scikit-learn's implementations (design §6) rather than hand-written
  formulas; the tests check them against hand-computed confusion counts and
  residuals, and end to end against models trained on real data.

**Trade-offs and failure cases**

- No confidence intervals yet (#19), so small joined subsets are noisy.
- Multiclass probability outputs (one score per class) are not supported;
  a single numeric prediction for a multiclass model is `unavailable`.
- Degradation flags need a baseline: #3 (3.4).

**Files changed**

- `analytics/src/driftwatch_analytics/performance/metrics.py` (new),
  `performance/__init__.py`, `api/performance.py`; `schema/types.py`
  (`task_type`), `schema/inference.py` (target typed by task)
- `analytics/pyproject.toml` (scikit-learn runtime)
- Tests: `tests/performance/test_metrics.py` (15),
  `tests/test_real_data_performance.py` (2), `tests/test_performance_api.py`
  (+4), `tests/schema/test_roles.py` (+6)
- Docs: `analytics/README.md`, `ML_MONITORING_DESIGN.md` §6,
  `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, this log

**Tests executed**

- `pytest`: 406 passed; `ruff format --check`, `ruff check`, `mypy` (strict)
  clean. Real data: logistic regression on breast cancer (ROC AUC > 0.95)
  and linear regression on diabetes; every metric equals scikit-learn's
  computed directly on the same predictions.
- Backend engine-contract tests against the updated engine: 21 passed.
- One test expectation was wrong: I expected AUC 2/3 for calibrated uniform
  scores; the correct value is 5/6 (∫ 2x(2x − x²) dx), which the engine
  produced (0.840 on 2,000 rows).

**Commit hash**

- `9edd204`

**Remaining work**

- 3.3b: backend stores and returns the metrics with each labels upload
  (closes #2).

---

## 2026-11-27 — Repository setup: license, templates, issues

**What changed** (requested by the maintainer: "open relevant issues … make
it a full-fledged repo")

- MIT license (maintainer's choice), declared in `analytics/pyproject.toml`
  (SPDX `license = "MIT"`, build requirement raised to setuptools 77 for
  PEP 639) and `backend/pom.xml`.
- `SECURITY.md` (no authentication in v0.x; private vulnerability reports),
  issue templates (bug, feature) and a pull request template.
- README: CI and license badges, an up-to-date status and "what it does
  today" list (it still described Milestone 2 as just started), getting
  started pointers, contributing/security/license sections.
- On GitHub: labels (`area: analytics|backend|frontend|ci`, `statistics`,
  `tech-debt`, `security`), milestones M3–M5, and issues #2–#19: one per
  remaining roadmap task (3.3–5.4) plus known limitations already recorded in
  the docs (single-instance recovery, immutable model columns, API auth,
  workflow linting, store clean-up, metric confidence intervals). The roadmap
  links each task to its issue; commits that finish one say `Closes #N`.
- Issue #1 was opened by the maintainer about the co-author line; that was
  resolved on 2026-11-22 (history rewritten before anyone cloned). Left open
  for the maintainer to close.

**Files changed**

- `LICENSE`, `SECURITY.md`, `.github/ISSUE_TEMPLATE/*`,
  `.github/pull_request_template.md` (new); `analytics/pyproject.toml`,
  `backend/pom.xml`
- `README.md`, `DEVELOPMENT_ROADMAP.md`, `CONTRIBUTING.md`, `CHANGELOG.md`,
  this log

**Tests executed**

- `pip install --no-deps -e .` with the new metadata (reports
  `License-Expression: MIT`), `pytest`: 379 passed; backend `spotless:check`
  clean after the `pom.xml` change.

**Commit hash**

- `5a32661` (license, templates) + `108c542` (README, roadmap links)

**Remaining work**

- 3.3 (#2), then 3.4 (#3).

---

## 2026-11-27 — Milestone 3.2b: label upload per run (backend)

**Feature implemented**

- Models gain an optional `recordIdColumn` (API, entity, Flyway V5). The API
  and two new check constraints require target, prediction and record id to
  be different columns. `ModelService.create` keeps its four-argument form
  (no record id) next to the new five-argument one.
- Reference registration also sends `record_id_column` from the model (and
  rejects it in client `options`, like the other role fields).
- `POST /api/v1/runs/{runId}/labels` (multipart `labels`): stores the file,
  calls the engine's `/v1/performance` with the run's pinned reference
  profile and the run's batch, then stores a `LABELS` dataset and a
  `run_labels` row with the join report in one transaction. `201` with the
  report. `GET` returns the newest upload (`404 labels-not-found` if none).
- V5: `run_labels` (composite foreign keys: the run and the labels file
  belong to the same model, the file is a `LABELS` dataset), `LABELS` added to
  the dataset roles.
- `AnalyticsClient.performance` and `PerformanceResult`; the backend checks
  that the report has the counts it relies on (else `502`).

**Why this design**

- *Synchronous* (unlike runs): a labels file is small and the join is a
  merge, so a background job would add states without a benefit.
- *Per run, using the run's pinned reference:* the join must use the same
  schema (target type, id column) that the batch was monitored with, even if
  a newer reference has been registered since.
- *Any run status:* the join needs only the batch; a run that failed drift
  (e.g. an engine outage) still has a batch whose labels can be joined.
- *History kept:* a corrected labels file becomes current without losing the
  earlier report.

**Trade-offs and failure cases**

- References registered before the model had a `recordIdColumn` (or a
  target) give `labels-not-configured`; the model's columns cannot be changed
  after creation yet, so such a model needs a new registration.
- The whole labels file is held in memory by the engine, like batches.
- Metrics are not computed yet (3.3); the stored report is only the join.

**Files changed**

- `backend/src/main/resources/db/migration/V5__add_labels.sql`
- `backend/src/main/java/io/driftwatch/backend/labels/` (new): `RunLabels`,
  `RunLabelsRepository`, `LabelService`, `LabelsController`,
  `LabelsResponse`, `LabelsNotFoundException`
- `model/`: `MonitoredModel`, `ModelService`, `ModelController`,
  `ModelResponse`, `CreateModelRequest`; `reference/ReferenceService`;
  `analytics/AnalyticsClient`, `PerformanceResult` (new);
  `dataset/DatasetRole`; `common/ApiExceptionHandler`, `ProblemTypes`
- Tests: `labels/LabelsApiTest` (10), `labels/LabelsSchemaTest` (7),
  `labels/LabelsEngineContractTest` (2, real engine); `model/ModelApiTest`,
  `reference/ReferenceApiTest`, `DatabaseSchemaTest`, `TestDatabase`
- Docs: `backend/README.md`, `ARCHITECTURE.md`, `DEVELOPMENT_ROADMAP.md`,
  `CHANGELOG.md`, this log

**Tests executed**

- `./mvnw verify`: 202 passed, 21 skipped (engine-contract tests, gated),
  Spotless clean.
- With a locally started real engine, full suite in reverse order: 223
  passed, 0 skipped. The contract test joins labels for 150 of 200 batch rows
  (one empty label, five unknown ids) and checks every count and
  `join_rate = 149/200`; duplicate ids are rejected by the real engine.
- `LabelsApiTest` repeated 3 times: green.
- Two expectations were wrong in my tests and fixed: the model table's
  column list (V5 adds `record_id_column` last), and a constraint test that
  checked two violations in one transaction (PostgreSQL aborts the
  transaction after the first); it is now parameterised.

**Commit hash**

- `a91475a`

**Remaining work**

- 3.3: classification and regression metrics on the joined rows, with
  degradation rules.
- Push 3.2a and 3.2b when approved. License decision (open).

---

## 2026-11-27 — Milestone 3.2a: joining labels by record id (engine)

**Feature implemented**

- `record_id_column` profile option and `ColumnRole.RECORD_ID`: the id column
  keeps its inferred type, is excluded (`record_id`) and never drift-tested.
  All three role columns must be different; none may be excluded.
- `performance.join_labels`: joins a labels CSV to a batch by record id and
  returns a `JoinReport` (rows on each side, rows without an id, matched,
  missing labels, invalid labels, joined, unmatched labels, `join_rate`) plus
  the joined rows (record id, batch row, parsed label) for 3.3's metrics.
- `POST /v1/performance` (`profile`, `current`, `labels`) returns the join
  report. New problem kinds: `labels-not-configured` (profile has no target
  or record id) and `duplicate-record-ids`; missing id/target columns are
  `schema-mismatch`.
- A drift batch without the record id still runs, with a warning that now
  says labels cannot be joined to it (it used to say "not needed").

**Why this design**

- *Problem:* labels arrive days after predictions; metrics need the two
  matched row by row, and a metric on a small matched subset is misleading
  unless the subset's size is shown (design §6).
- *Strict join:* exact-text ids (no numeric normalisation: `007` is not `7`)
  and duplicates rejected, because a wrong or ambiguous match silently
  corrupts every metric computed from it. Every kind of gap is counted, so a
  low join rate can be explained, not just observed.
- *In the stateless engine:* the join needs the target's type from the
  profile, and 3.3's metrics will run on the joined rows in the same request.
- *Counts, not ids, in errors:* the engine never echoes request contents, and
  record ids can be personal data.

**Trade-offs and failure cases**

- Ids that differ only in formatting (`7` vs `7.0`, case) do not match.
- The whole batch and the labels are held in memory, like drift.
- `/v1/performance` returns only the join until 3.3 adds metrics.

**Files changed**

- `analytics/src/driftwatch_analytics/performance/` (new): `join.py`,
  `__init__.py`; `api/performance.py` (new), `main.py`
- `analytics/src/driftwatch_analytics/schema/`: `types.py`, `inference.py`,
  `validation.py`; `api/profile.py`
- Tests: `tests/performance/test_join.py` (17), `tests/test_performance_api.py` (8)
- Docs: `analytics/README.md`, `ML_MONITORING_DESIGN.md` §6,
  `ARCHITECTURE.md`, `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, this log

**Tests executed**

- `pytest`: 379 passed; `ruff format --check`, `ruff check`, `mypy` (strict)
  clean.

**Commit hash**

- `9dc600d`

**Remaining work**

- 3.2b: `recordIdColumn` on models (V5 migration), sent when profiling;
  `POST /api/v1/runs/{runId}/labels` storing the labels and the join report.
- Push when approved. License decision (open).

---

## 2026-11-27 — Milestone 3.1b: model columns sent to the engine (backend)

**Feature implemented**

- `ReferenceService.register` merges the client's `options` with the
  model's `task_type` (always), `prediction_column` and `target_column` (when
  set) before profiling. A client `options` that sets any of the three is
  `400 invalid-parameter`, checked before the upload is stored.
- `ReferenceResponse` columns include `role` (`feature` for profiles that
  predate roles).
- Runs need no change: the roles live in the stored profile, so
  `summary.prediction_drift` and label-less batches work for every run of a
  model registered with these columns.

**Why this design**

- The model registry already records the task and the two columns (2.3);
  making them the only source avoids a reference whose roles contradict the
  model, which would silently skew prediction drift and later performance
  metrics.
- Always sending `task_type` costs nothing and keeps the engine's view of the
  model complete for Milestone 3.

**Trade-offs and failure cases**

- References registered before this change have no roles; re-register the
  reference to get prediction drift for such a model.
- A model whose prediction or target column is not in the CSV gets the
  engine's `invalid-options` (422) at registration, naming the column.

**Files changed**

- `backend/src/main/java/io/driftwatch/backend/reference/ReferenceService.java`,
  `ReferenceResponse.java`
- Tests: `reference/ReferenceApiTest` (model columns sent, options cannot set
  them, roles shown, role default), `run/PredictionDriftEngineContractTest`
  (new, real engine)
- Docs: `backend/README.md`, `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, this log

**Tests executed**

- `./mvnw verify`: 182 passed, 19 skipped (engine-contract tests, gated),
  Spotless clean.
- With a locally started real engine, full suite in reverse order: 201
  passed, 0 skipped. The new contract test checks a probability `score`
  inferred as the numeric prediction, `defaulted` as the target, prediction
  drift flagged on shifted scores with no input drift, a label-less batch
  accepted with no issues, and a batch without predictions rejected.

**Commit hash**

- `da10469`

**Remaining work**

- 3.2: ground-truth upload and join by `record_id`, with join-rate reporting.
- Push 3.1a and 3.1b when approved. License decision (open).

---

## 2026-11-27 — Milestone 3.1a: prediction and target columns (engine)

**Feature implemented**

- Schema columns have a `role`: `feature`, `prediction` or `target`
  (`ColumnRole`), defaulting to `feature`, so profiles stored before this
  change load unchanged (no format-version bump; a test strips `role` from a
  stored profile and runs drift on it).
- `ProfileOptions` gains `task_type`, `prediction_column`, `target_column`.
- Prediction column: always monitored (exempt from the identifier and
  datetime heuristics). Type, unless overridden: regression → numeric;
  classification → numeric when the values look like probabilities (all in
  [0, 1], at least one not whole), otherwise labels (categorical, or boolean
  for `0/1`, `yes/no`, `true/false`). `source` is the new `task_type`.
- Target column: inferred type kept, excluded from drift
  (`ExclusionReason.TARGET_COLUMN`); a current batch without it gets no
  warning (labels arrive later).
- `/v1/drift`: each result carries its `role`; summary counts and
  `dataset_drift` cover input features only; new `summary.prediction_drift`
  (`null` without a prediction column or with too little data).
- Contradictory options (unknown column, prediction without task type, same
  column for both roles, role column also excluded) → `invalid-options`.

**Why this design**

- *Problem:* the prediction column was just another feature (an integer
  class label with more than 10 classes was even inferred as numeric), its
  drift was mixed into `dataset_drift`, and a reference containing the label
  column made every label-less production batch fail with `schema-mismatch`.
- *Auto-detection* was chosen by the maintainer over an explicit
  `predictionType` on the model: no API or migration change, and the existing
  `overrides` already cover the cases the rule gets wrong.
- Prediction drift is reported apart from input drift because they mean
  different things (design §1, §5) and DriftWatch does not merge signals.

**Trade-offs and failure cases**

- Scores that are only ever exactly 0.0/1.0, or probabilities rounded to
  whole numbers, are treated as labels; an override fixes it.
- `summary.n_features` no longer counts the prediction column. Clients that
  did not use roles see no change.
- The backend does not send roles yet (3.1b), so nothing changes for
  registered models until then.

**Files changed**

- `analytics/src/driftwatch_analytics/schema/`: `types.py` (`ColumnRole`,
  `TaskType`, `TypeSource.TASK_TYPE`, `ExclusionReason.TARGET_COLUMN`),
  `inference.py` (roles, prediction rule), `validation.py` (silent missing
  target), `__init__.py`
- `analytics/src/driftwatch_analytics/drift/evaluation.py` (`role` on
  results), `api/drift.py` (summary), `api/profile.py` (options)
- Tests: `tests/schema/test_roles.py` (24), `tests/test_prediction_api.py`
  (13); `tests/test_api.py`, `tests/schema/test_inference.py` (expectations
  for the new summary field and reworded error message)
- Docs: `analytics/README.md`, `ML_MONITORING_DESIGN.md` §5 and §7,
  `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, this log

**Tests executed**

- `pytest`: 354 passed; `ruff format --check`, `ruff check`, `mypy` (strict)
  clean.
- Backend engine-contract tests against the changed engine: 16 passed (the
  backend is unaffected until it sends roles).
- Three test expectations were wrong and corrected, not the code: `0/1` and
  `yes/no` are boolean tokens in this engine, so such labels are `boolean`
  (scored with the categorical methods, as intended); and a test helper
  wrote `""` into a float column, which pandas refuses (now `NaN`).

**Commit hash**

- `82370a9`

**Remaining work**

- 3.1b: backend sends the model's task type and columns when profiling;
  reference response shows roles; options that set them directly rejected.
- Push when approved. License decision (open).

---

## 2026-11-27 — Milestone 2.8: run results API

**Feature implemented**

- `GET /api/v1/runs/{runId}/features`: the engine's per-feature results
  (`FeatureDriftResult`, schema order, exactly as stored) with
  `totalFeatures` / `returnedFeatures` and an optional `drifted=true|false`
  filter. A run that is not `SUCCEEDED` gives `409 run-not-succeeded` with
  `runStatus`, so a client can tell "still running" from "failed".
- `GET /api/v1/models/{id}/runs?page&size`: run history of every status,
  newest first, same page shape and limits as the model list (size 1–100).
  Items are identical to `GET /api/v1/runs/{runId}`.
- `RunQueries` (JDBC): one read model (`RunRow`) behind run detail and
  history. PostgreSQL removes the feature list (`result - 'features'`) for
  run views and extracts only it (`result -> 'features'`) for the features
  endpoint. `GET /api/v1/runs/{runId}` now uses it too; `RunResponse` is built
  from `RunRow` (the `POST` still builds from the just-created entity, so it
  always shows `PENDING`).

**Why this design**

- *Problem:* 2.7 stored complete results but only exposed a summary; a
  dashboard needs per-feature verdicts (4.4) and the history of runs (4.6).
- *SQL-side JSON:* with results stored whole (D7), loading a history page
  through JPA would read every feature of every run. Letting PostgreSQL
  slice the `JSONB` keeps each response proportional to what it returns.
- *Passed through, not re-modelled:* feature objects keep the engine's field
  names, like `summary` already does; the Java side has no copy of the
  statistics model to keep in sync.
- *Features not paginated:* the list is bounded by the number of monitored
  columns and lives in one row; a filter is more useful than pages. (The 2.7b
  entry said a paginated features endpoint would come; on implementing it,
  pagination added nothing, so it was left out.)

**Trade-offs and failure cases**

- The API mixes camelCase envelopes with snake_case engine payloads; this is
  documented and consistent (all engine-produced JSON is snake_case).
- Count and page are two queries; a run created between them can make
  `totalItems` momentarily off by one (same as Spring Data paging).
- Offset paging: deep pages scan more rows. Fine at the expected scale.

**Files changed**

- `backend/src/main/java/io/driftwatch/backend/run/`: `RunQueries`, `RunRow`,
  `RunPageResponse`, `FeatureResultsResponse`, `RunNotSucceededException`
  (new); `RunController`, `RunResponse`
- `backend/src/main/java/io/driftwatch/backend/common/ApiExceptionHandler.java`,
  `ProblemTypes.java`
- Tests: `run/RunResultsApiTest` (new, 14 tests); `run/RunEngineContractTest`
  (real features and history over HTTP)
- Docs: `backend/README.md`, `ARCHITECTURE.md`, `DEVELOPMENT_ROADMAP.md`
  (Milestone 2 complete), `CHANGELOG.md`, this log

**Tests executed**

- `./mvnw verify`: 179 passed, 16 skipped (engine-contract tests, gated on
  `DRIFTWATCH_ANALYTICS_URL`), Spotless clean.
- With a locally started real engine, full suite in reverse order: 195
  passed, 0 skipped. The contract test checks a real drifted feature
  (`psi > effective_threshold`) and that history returns the same run view.
- `RunResultsApiTest` repeated 3 times: green.
- A documentation edit script stopped on a wrong match (it asserts every
  replacement); the remaining edits were re-applied and the diff reviewed.

**Commit hash**

- `498dc9e`

**Remaining work**

- Milestone 3: prediction drift and performance metrics (3.1 prediction
  column handling first).
- Push this commit when approved.
- License decision (open).

---

## 2026-11-26 — Milestone 2.7b: monitoring runs API

**Feature implemented**

- `POST /api/v1/models/{id}/runs` (multipart `current` + optional JSON
  `config`): stores the batch, queues a run and answers `202 Accepted` with
  `Location: /api/v1/runs/{runId}` and the `PENDING` run.
- `GET /api/v1/runs/{runId}`: status, the compared dataset, the requested
  config, timestamps and either `result` (engine and profile versions, row
  count, summary, the full applied config, issues, warnings) or `error`
  (`type` URN, `message`, `details`). Per-feature results stay in the
  database until 2.8.
- Problem types: `reference-required` (409: the model exists but has no
  reference, a precondition rather than a missing resource),
  `run-not-found` (404), `run-capacity-exceeded` (503, `Retry-After: 30`).
  A `config` that is not a JSON object is `400 invalid-parameter`.

**Why this design**

- `202` + `Location` is the standard shape for work that finishes later; the
  client polls instead of holding a connection for minutes.
- `error.type` uses the same `urn:driftwatch:problem:` scheme as HTTP
  errors, so a client handles "the engine rejected my batch" the same way
  whether it happened synchronously (reference registration) or in a run.
- The summary is returned but not the per-feature list: it keeps polling
  responses small, and 2.8 adds a dedicated, paginated features endpoint.

**Found by the real-engine test**

- The new HTTP contract test first sent `{"psi_threshold": 0.25}` and the run
  came back `FAILED` with `invalid-config` ("Extra inputs are not
  permitted"): `DriftConfig` is nested (`{"numeric": {"psi_threshold": …}}`).
  The code was right and showed the failure correctly; the test data and the
  mocked fixtures from 2.7a used the wrong shape. They now use the nested
  shape, and the rejection became its own contract test.

**Trade-offs and failure cases**

- Clients must poll; there is no push notification (alerting is on the
  "later" list).
- An invalid `config` value is reported by the run (`FAILED`,
  `invalid-config`), not by the `POST`, because only the engine knows the
  schema. Mirroring the engine's validation in Java would duplicate it.

**Files changed**

- `backend/src/main/java/io/driftwatch/backend/run/RunController.java`,
  `RunResponse.java`, `InvalidConfigException.java` (new)
- `backend/src/main/java/io/driftwatch/backend/common/ApiExceptionHandler.java`,
  `ProblemTypes.java`
- Tests: `run/RunApiTest` (new); `run/RunCapacityTest` (HTTP 503 case),
  `run/RunEngineContractTest` (HTTP end to end, rejected config),
  `run/RunFixtures`, `run/RunLifecycleTest` (nested config shape)
- Docs: `backend/README.md`, `ARCHITECTURE.md`, `DEVELOPMENT_ROADMAP.md`,
  `CHANGELOG.md`, this log

**Tests executed**

- `./mvnw verify`: 165 passed, 16 skipped (engine-contract tests, gated on
  `DRIFTWATCH_ANALYTICS_URL`), Spotless clean.
- With a locally started real engine, full suite in reverse order: 181
  passed, 0 skipped (16 engine-contract tests, 4 of them for runs).
- `RunApiTest` + `RunCapacityTest` repeated 3 times: green.

**Commit hash**

- `025c729`

**Remaining work**

- 2.8: `GET /api/v1/runs/{runId}/features` (per-feature results) and run
  history per model (`GET /api/v1/models/{id}/runs`, paginated).
- Push the two 2.7 commits when approved; CI has not run on them yet.
- License decision (open).

---

## 2026-11-26 — Milestone 2.7a: monitoring run lifecycle

**Feature implemented**

- `V4__create_monitoring_run.sql`: `monitoring_run` with status, the
  requested config, the engine's full result (`JSONB`), failure fields
  (`error_kind`, `error_message`, `error_details`) and timestamps. One check
  constraint ties each status to exactly its fields (a `SUCCEEDED` run has a
  result and engine version; a `FAILED` run has a reason and no result; a
  `PENDING` run has not started). Composite foreign keys make the compared
  dataset a `CURRENT` dataset of the same model and the reference a reference
  of the same model; each batch belongs to one run.
- `RunService.submit`: reserve executor capacity, pin the current reference,
  store the file, insert dataset + `PENDING` run in one transaction, then
  queue the run after the commit.
- `RunExecutor`: fixed worker pool plus a semaphore of
  `concurrency + queue-capacity` slots, reserved *before* anything is stored,
  so a refused submission leaves no file, dataset or run behind.
- `RunWorker`: claims the run with a conditional `UPDATE … WHERE status =
  'PENDING'` (a run starts at most once), calls `/v1/drift` with no
  transaction open, validates the response's required fields and stores the
  result or a failure reason in one transaction. No automatic retries.
- `RunRecovery`: at startup, before the web server accepts requests, marks
  `PENDING`/`RUNNING` runs `FAILED` (`interrupted`).
- `ReferenceService.currentId` (id only, without loading the multi-MB
  profile) and `get`; `DatasetService.resource(Dataset)`.
- HTTP endpoints are deliberately left for 2.7b so this commit stays one
  reviewable piece (persistence and concurrency).

**Why this design**

- *Problem:* drift on a 100 MB batch can take minutes; an HTTP request
  should not wait that long, and the result must survive the request.
- *Async with a stored state machine:* the client gets a run id at once and
  polls. Every terminal state is complete by construction (database checks),
  so a run can never look finished with half a result.
- *Bounded:* each run holds a whole batch in the engine's memory. Two workers
  and a 20-run queue by default; beyond that the backend says "try later"
  rather than queueing without limit.
- *Results as JSON (D7, changes the architecture sketch):* the planned
  `feature_drift_result` table was dropped. Results are always read per run,
  and the engine owns their shape; storing them whole mirrors the reference
  profile and needs no migration when the engine adds a field.
- *Fail, don't resume, after a restart (D8):* re-queueing could loop on a
  batch that crashes the engine; failing tells the client what happened.

**Trade-offs and failure cases**

- Single instance only: a second instance starting up would fail the first
  one's in-flight runs. Needs a lease/owner column before scaling out.
- A restart loses queued runs (they become `FAILED`, `interrupted`).
- If the database is down when a worker stores the outcome, the run stays
  `RUNNING` until the next start, when recovery fails it.
- The engine validates `config` only when the run executes, so a bad config
  becomes a `FAILED` run (`invalid-config`) rather than an immediate `400`.
- Cross-run per-feature queries (drift over time) need JSONB operators.

**Files changed**

- `backend/src/main/resources/db/migration/V4__create_monitoring_run.sql`
- `backend/src/main/java/io/driftwatch/backend/run/` (new):
  `MonitoringRun`, `MonitoringRunRepository`, `RunStatus`, `RunService`,
  `RunWorker`, `RunExecutor`, `RunRecovery`, `RunConfiguration`,
  `RunProperties`, `RunCapacityExceededException`, `RunNotFoundException`,
  `ReferenceRequiredException`
- `backend/src/main/java/io/driftwatch/backend/reference/ReferenceService.java`,
  `ReferenceRepository.java`; `dataset/DatasetService.java`
- `backend/src/main/resources/application.yml` (`driftwatch.runs.*`)
- Tests: `run/RunLifecycleTest`, `run/RunCapacityTest`,
  `run/MonitoringRunSchemaTest`, `run/RunEngineContractTest`, `run/RunFixtures`;
  `DatabaseSchemaTest` (V4 in history), `TestDatabase` (deletes runs first)
- Docs: `backend/README.md`, `ARCHITECTURE.md`, `DEVELOPMENT_ROADMAP.md`,
  `CHANGELOG.md`, this log

**Tests executed**

- `./mvnw verify`: 164 passed, 12 skipped (engine-contract tests, gated on
  `DRIFTWATCH_ANALYTICS_URL`), Spotless clean.
- Engine-contract tests against a locally started real engine: 14 passed,
  including the new `RunEngineContractTest` (a +15 shift in `age` is flagged,
  the unshifted `region` is not; a batch without `age` fails with
  `schema-mismatch`).
- Flakiness: `RunLifecycleTest` + `RunCapacityTest` repeated 5 times, and the
  full suite in reverse order (166 passed with the engine running); all green.
- One test expectation was wrong and fixed: an unknown status violates both
  the status and the state check, and PostgreSQL reports the state check
  first; the test now asserts a check-constraint violation.

**Commit hash**

- `b70a73d`

**Remaining work**

- 2.7b: `POST /api/v1/models/{id}/runs` (multipart `current` + optional
  `config`, `202 Accepted`), `GET /api/v1/runs/{runId}`, problem types
  (`run-capacity-exceeded` 503, `reference-required` 409, `run-not-found`
  404), API tests and an HTTP engine-contract test.
- 2.8: per-feature results and run history.
- License decision (open).

---

## 2026-11-22 — Publish to GitHub

**What changed**

- Published the repository at
  <https://github.com/lakshaydevoo-arch/DriftWatch> (public), with the
  maintainer's approval.
- Before the first push, the author and committer email of all 22 local
  commits was changed to the maintainer's GitHub noreply address, with the
  maintainer's approval. GitHub refused the push otherwise (its email-privacy
  protection). Nothing had been published, so no one else's history depends
  on the old hashes. Content, messages and dates are unchanged; the final tree
  is identical. The pre-rewrite history is kept locally on the branch
  `backup/pre-noreply-email`, which is not pushed.
- This repository's `user.email` now uses the noreply address.
- At the maintainer's request, the `Co-Authored-By: Claude` trailer was
  removed from every commit message, so the AI assistant is not listed as a
  repository contributor (it is credited elsewhere, as the maintainer
  decides). This needed one force-push of `main`, approved by the
  maintainer, minutes after the first push and before anyone else could
  have cloned it. Code, dates, authors and subjects are unchanged. The
  history before this step is kept locally on `backup/pre-remove-coauthor`
  (not pushed). Future commits do not carry the trailer.
- Every commit hash in this log was updated to the final rewritten hash
  (23 references). Old → new:

  - `2837056` → `370c809`
  - `14e185b` → `8caa76b`
  - `ef89481` → `35c5b9a`
  - `faabff3` → `2056842`
  - `3eb1c86` → `c4dc3bb`
  - `627ce5e` → `b6211ff`
  - `3176f63` → `231136a`
  - `16d48c6` → `86d70a8`
  - `0df8853` → `4163004`
  - `f50d149` → `2144b9c`
  - `25ac76b` → `ef2cd9c`
  - `1d5151d` → `62b0c59`
  - `b26ab31` → `11a7aed`
  - `979676f` → `1c12c46`
  - `86f6b4c` → `ae827f6`
  - `f938d2e` → `5f6a08a`
  - `f97372f` → `0e04631`
  - `6742520` → `139fd24`
  - `a16d2e9` → `a62547a`
  - `3560eac` → `eebaef8`
  - `c33fa43` → `7a08deb`
  - `aa32835` → `5ffdb81`

**Files changed**

- `DEVELOPMENT_LOG.md`

**Checks**

- First CI runs on GitHub (manually dispatched, since the triggering
  commit was docs-only): `analytics`, `backend` and `engine-contract` all
  passed; re-run after the force-push.
- History scanned for tokens, keys, passwords, `.env` files and large files
  before publishing: none found.
- No code changed, so tests were not re-run for this entry; CI runs on GitHub
  for the first time with this push.

**Commit hash**

- `9147086` (noreply hash update) + `52496a6` (co-author removal hash update)

**Remaining work**

- Choose a license (MIT or Apache-2.0).
- Task 2.7: monitoring run lifecycle.

---

## 2026-11-21 — Milestone 2.6: reference registration workflow

**Feature implemented**

- `POST /api/v1/models/{id}/reference` (multipart `file` + optional JSON
  `options`) and `GET /api/v1/models/{id}/reference` (current reference).
  Responses include the inferred columns, row count, engine version, issues
  and the dataset; the full profile stays in the database.
- `V3__create_reference_profile.sql`: `reference_profile` with the profile and
  issues as `JSONB` (shape checked with `jsonb_typeof`), positive row count,
  one profile per dataset, and a **composite foreign key**
  `(dataset_id, model_id, dataset_role) → dataset (id, model_id, role)`, so
  the database guarantees that a reference points at a `REFERENCE` dataset of
  the same model.
- `ReferenceService.register`: check and store the file, then profile, with
  no transaction open; then insert dataset + reference in one transaction.
  Re-registration keeps history; the newest is current.
- `DatasetService` split into `storeFile` (no transaction) and `record`
  (`Propagation.MANDATORY`, so it cannot run outside the caller's
  transaction); `ContentAddressedFileStore.resource`.
- Error mapping: engine rejections pass through with the engine's own problem
  type (422; 413 for size), unavailable → 503 + `Retry-After` (address logged,
  not returned), contract violations → 502, plus `upload-too-large`,
  `empty-upload`, `invalid-upload`, `reference-not-found` and the missing
  `file` part. Multipart limit tied to `driftwatch.datasets.max-upload-size`.
- Tests: `TestDatabase.clear` deletes tables in foreign-key order for all
  test classes; `Multipart` builds request bodies. The `engine-contract`
  workflow now runs every `*EngineContractTest`.

**Design decisions**

- **Synchronous profiling**, because registration is a one-off, interactive
  action and the user wants to see the inferred schema. Monitoring runs (2.7)
  will run in the background.
- **Write only on success.** Rows appear only after profiling succeeds, so no
  status column and no half-registered references. The cost is that failed
  attempts are not recorded in the database (they are logged and returned to
  the client).

**Files changed**

- `backend/src/main/resources/db/migration/V3__create_reference_profile.sql`
- `backend/src/main/java/io/driftwatch/backend/reference/*` (7 files)
- `backend/src/main/java/io/driftwatch/backend/dataset/{DatasetService,ContentAddressedFileStore}.java`
- `backend/src/main/java/io/driftwatch/backend/analytics/{AnalyticsProtocolException,AnalyticsRejectedException,AnalyticsUnavailableException}.java` (public constructors)
- `backend/src/main/java/io/driftwatch/backend/common/{ApiExceptionHandler,ProblemTypes}.java`
- `backend/src/main/resources/application.yml`
- Tests: `reference/{ReferenceApiTest,ReferenceUploadLimitTest,ReferenceRegistrationEngineContractTest}.java`,
  `{TestDatabase,Multipart}.java`, updated `DatabaseSchemaTest`,
  `DatasetServiceTest`, `ModelApiTest`
- `.github/workflows/engine-contract.yml`, `backend/README.md`,
  `ARCHITECTURE.md`, `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`,
  `DEVELOPMENT_LOG.md`

**Tests executed** (Temurin 21.0.13, PostgreSQL 16.16, engine 0.1.0.dev0)

- `./mvnw verify`: **124 passed, 12 skipped** (the engine contract tests), in
  both alphabetical and reverse class order.
  - `ReferenceApiTest` (20, mocked engine): 201 with `Location`, columns,
    issues and SHA-256; the engine receives exactly the uploaded bytes and the
    file name; the profile is stored unchanged and is queryable as `JSONB`; GET
    equals POST; re-registration keeps history; options forwarded or omitted;
    rejection pass-through with no rows; engine 413 → 413; 503 with
    `Retry-After` and no internal address; 502 for a contract violation and for
    a profile without `n_rows`; unknown model 404 without calling the engine;
    empty file 400 without calling the engine; missing part; malformed and
    non-object options; 415; `reference-not-found`.
  - `ReferenceUploadLimitTest` (3): file-store limit, multipart limit, exact
    limit accepted.
- **Against the real engine** (`*EngineContractTest`): **12 passed**: end to
  end registration with inferred numeric/categorical/identifier columns, GET
  equal to POST, `JSONB` profile queried in SQL, options reach the engine
  (`user_excluded`), real `invalid-csv` rejection with no rows, plus the 9
  client contract tests. No tracebacks in the engine log.

**Issues found and fixed during verification**

- `DatabaseSchemaTest` listed migrations exactly and failed once V3 existed,
  as intended; updated. The new foreign keys required deleting
  `reference_profile` first in every cleanup, now centralised in
  `TestDatabase.clear`.
- Two test bugs of mine: re-stubbing with `when(mock.call())` invoked the
  previous Mockito answer with null arguments (NPE), so I switched to
  `doThrow/doAnswer().when(mock)`; and I expected monitored columns to omit
  `excludedReason`, while the API (like `ModelResponse`) returns explicit
  `null`.
- Spotless kept re-wrapping test code between my edits; edits are now made
  by position after reading the formatted file.

**Known limitations**

- Profiling is synchronous, so a very large file holds an HTTP request and a
  server thread for up to the 5-minute read timeout.
- Failed registration attempts are not stored (logged only).

**Commit hash**

- `5ffdb81`

**Remaining work**

- 2.7 monitoring run lifecycle (`PENDING → RUNNING → SUCCEEDED/FAILED`) on a
  bounded executor.

**Open decisions**: license (MIT vs Apache-2.0); repository publication;
optional rename of the `io.driftwatch` package.

---

## 2026-11-21 — Milestone 2.5: analytics engine client

**Feature implemented**

- `analytics.AnalyticsClient`: `health()`, `profile(csv, filename, options)`,
  `drift(profileJson, csv, filename, config)` with Spring `RestClient` on the
  JDK HTTP client (HTTP/1.1, connect and read timeouts).
- Sealed `AnalyticsException` hierarchy: `AnalyticsRejectedException`
  (DriftWatch 4xx problem; keeps status, kind, detail, errors),
  `AnalyticsUnavailableException` (refused, timeout, 5xx),
  `AnalyticsProtocolException` (contract violations).
- `AnalyticsProperties` (`driftwatch.analytics.*`, validated at startup).
- `.github/workflows/engine-contract.yml`: installs the engine from its lock
  file, starts it, and runs `AnalyticsEngineContractTest`; triggered by
  changes to `analytics/` or `backend/`.

**Design decisions**

- **No retries in the client:** requests are idempotent (stateless
  engine), but re-sending large uploads doubles the load; the caller decides.
- **JSON trees, not Java copies of the engine's models:** the backend
  stores profiles and results as JSON and should not duplicate a data model
  it does not own.
- **`exchange()` instead of Spring's default status handling**, which would
  hide the engine's problem `type`.
- **Contract test against the real engine** rather than recorded fixtures:
  fixtures go stale without anyone noticing, while a real engine in CI fails
  as soon as either side changes the contract.

**Files changed**

- `backend/src/main/java/io/driftwatch/backend/analytics/*` (10 files)
- `backend/src/main/resources/application.yml`
- `backend/src/test/java/io/driftwatch/backend/analytics/{AnalyticsClientTest,AnalyticsEngineContractTest}.java`
- `.github/workflows/engine-contract.yml`
- `backend/README.md`, `CONTRIBUTING.md`, `ARCHITECTURE.md` (layout, D6),
  `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, `DEVELOPMENT_LOG.md`

**Tests executed** (Temurin 21.0.13; engine 0.1.0.dev0 on Python 3.13.15)

- `./mvnw verify`: **101 passed, 9 skipped** (the contract tests, which
  need an engine). New: 15 stub-server tests covering multipart format (file
  part name, file name, `text/csv`; profile as an `application/json` file
  part; options and config), 32 MB upload, rejected 422/413 with kind and
  errors, `about:blank` and non-problem 4xx as protocol errors, 500 and HTML
  503 as unavailable, invalid JSON, missing field, **refused connection**
  (closed port), **read timeout** (300 ms limit, finishes in under 2 s).
- **Contract test against the real engine: 9 passed**: health, profile,
  options pass-through, profile → drift round trip (no drift; 1 sd shift
  flagged on `age` only), config pass-through, and the real `invalid-csv`,
  `schema-mismatch`, `invalid-profile` and `invalid-options` rejections. The
  engine's log shows 8 × 200 and 4 × 422, with no server errors.
- Replayed the `engine-contract` workflow steps locally: 9 passed.

**Issues found and fixed during verification**

- `MultipartBodyBuilder` failed with `NoClassDefFoundError:
  org/reactivestreams/Publisher`: it belongs to Spring's reactive stack.
  Replaced with `LinkedMultiValueMap` + `HttpEntity` parts (servlet-side
  `FormHttpMessageConverter`) instead of adding a reactive dependency.
- A test expected `multipart/form-data; boundary=`; Spring sends no space
  after `;`, which is equally valid (RFC 9110). The assertion now ignores the
  whitespace.

**Not verified**

- The `engine-contract` workflow has not run on GitHub (repository not
  published).

**Commit hash**

- `7a08deb`

**Remaining work**

- 2.6 reference registration workflow: `POST /api/v1/models/{id}/reference`
  → store → profile → persist schema and profile (V3 migration).

**Open decisions**: license (MIT vs Apache-2.0); repository publication;
optional rename of the `io.driftwatch` package.

---

## 2026-11-21 — Milestone 2.4: content-addressed dataset storage

**Scope decision:** the roadmap gives the public upload endpoints to 2.6
(reference registration) and 2.7 (monitoring runs). This task builds the
storage layer they will share, with no new endpoint, to avoid API surface
the plan does not call for.

**Feature implemented**

- `V2__create_dataset.sql`: `dataset` (UUID id, FK to `monitored_model` with
  `ON DELETE RESTRICT`, role check, lower-case hex SHA-256 check, positive
  size, optional original file name, `created_at`; index on
  `(model_id, created_at)`). Only columns this task fills.
- `ContentAddressedFileStore`: streaming SHA-256 and size limit, temporary
  file inside the root, read-only file, atomic move to
  `<root>/ab/cd/<hash>`, deduplication, strict hash validation.
- `Dataset` entity (UUIDv7, microsecond `createdAt`, model referenced by
  id), `DatasetRepository`, `DatasetService.store/forModel/open`,
  `DatasetProperties` (`driftwatch.datasets.*`, validated at startup).
- Test resources: each test context stores files in a fresh temporary
  directory, never in the working tree; `.gitignore` covers
  `backend/storage/` for local runs.

**Design decisions**

- **No transaction during the upload:** model check, then file copy, then
  a short insert transaction, so slow 100 MB uploads cannot exhaust the
  connection pool. The cost is possible unreferenced blobs if the insert
  fails; they are harmless and reusable (content addressing).
- **Path derived from the hash, not stored**, so the store root can move.
- **No CSV parsing in the backend:** the engine is the single
  implementation of the parsing rules.

**Files changed**

- `backend/src/main/resources/db/migration/V2__create_dataset.sql`
- `backend/src/main/java/io/driftwatch/backend/dataset/*` (10 files)
- `backend/src/main/resources/application.yml`, `backend/src/test/resources/application.properties`
- `backend/src/test/java/io/driftwatch/backend/dataset/{ContentAddressedFileStoreTest,DatasetServiceTest}.java`
- `backend/src/test/java/io/driftwatch/backend/{DatabaseSchemaTest,model/ModelApiTest}.java`
- `.gitignore`, `backend/README.md`, `ARCHITECTURE.md` (§6, D5),
  `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, `DEVELOPMENT_LOG.md`

**Tests executed** (Temurin 21.0.13, PostgreSQL 16.16 via Testcontainers)

- `./mvnw verify`: **86 passed** (34 new).
  - File store (16): hash and layout; deduplication; distinct content;
    limit boundary (exact OK, +1 rejected, nothing kept); endless stream cut
    off; empty rejected; 20 MB random content; read-only permissions;
    8 concurrent stores of the same content give one file and no temp
    leftovers; 4 invalid addresses including `../`; missing file.
  - Dataset service (13): store and read back; storage under the test temp
    directory; duplicate content gives two rows and one file; unknown model
    rejected before anything is written; oversized, empty and 4 invalid
    file names rejected without a row; name length 255/256; optional name;
    a traversal-looking name never becomes a path.
  - Schema (5 new): migration history V1 + V2; FK required; model with
    datasets cannot be deleted; role, hash format and size checks.
- The suite also passes with **reverse class order**
  (`-Dsurefire.runOrder=reversealphabetical`), checking the isolation fix.
- No `backend/storage/` created in the working tree.

**Issues found and fixed during verification**

- **Schema validation caught a type mismatch:** V2 first declared
  `sha256 CHAR(64)` while the entity maps `VARCHAR`; Hibernate's `validate`
  mode refused to start. Changed to `VARCHAR(64)` (PostgreSQL pads `CHAR`;
  the check already fixes the length). V2 had not been committed or applied
  to any persistent database, so editing it was safe.
- **Test isolation:** `DatasetServiceTest` committed a model that collided
  with `DatabaseSchemaTest` (same cached Spring context, so same database),
  an order-dependent failure. Every class now cleans up after itself, the
  schema test starts from empty tables inside its rolled-back transaction,
  and `ModelApiTest` deletes datasets before models.
- I first wrote a near-vacuous assertion in the path-traversal test;
  replaced it with a direct check that every stored file is named by its
  hash.

**Known limitations**

- Unreferenced blobs are not cleaned up yet.
- Each test context leaves a small temporary directory (about 4 KB) in the
  OS temp folder.

**Commit hash**

- `eebaef8`

**Remaining work**

- 2.5 analytics HTTP client with timeouts and error mapping.

**Open decisions**: license (MIT vs Apache-2.0); repository publication;
optional rename of the `io.driftwatch` package.

---

## 2026-11-21 — Milestone 2.3: model registry API

**Feature implemented**

- Package `io.driftwatch.backend.model`: `MonitoredModel` entity (UUIDv7 id
  via Hibernate's `@UuidGenerator(style = VERSION_7)`, `createdAt` truncated
  to microseconds), `MonitoredModelRepository`, `ModelService`,
  `ModelController`, records `CreateModelRequest` / `ModelResponse` /
  `ModelPage`.
- Endpoints: `POST /api/v1/models` (201 + `Location`), `GET /api/v1/models/{id}`,
  `GET /api/v1/models` (paginated, sorted by name then id for stable pages,
  size 1–100).
- Validation (Bean Validation, `spring-boot-starter-validation`): slug
  names, required task type, column names without blank/edge whitespace or
  line breaks, prediction ≠ target, unknown JSON fields rejected
  (`spring.jackson.deserialization.fail-on-unknown-properties`).
- `common.ApiExceptionHandler` + `ProblemTypes`: every error is RFC 9457 with
  `urn:driftwatch:problem:` types (same scheme as the engine); specific but
  safe messages (unknown field name, allowed enum values, expected parameter
  type); a catch-all 500 that logs details and returns none.

**Design decisions**

- **Uniqueness from the database constraint, not check-then-insert**, so
  concurrent requests cannot both succeed. `saveAndFlush` makes the
  violation surface inside the service, where it becomes a 409.
- **Reject, don't correct:** no trimming or lower-casing of names.
- **Microsecond `createdAt`:** PostgreSQL stores microseconds, so a
  nanosecond value returned by `POST` would differ from a later `GET`.

**Files changed**

- `backend/src/main/java/io/driftwatch/backend/model/*` (9 files),
  `backend/src/main/java/io/driftwatch/backend/common/{ApiExceptionHandler,ProblemTypes}.java`
- `backend/src/main/resources/application.yml`, `backend/pom.xml`
- `backend/src/test/java/io/driftwatch/backend/model/ModelApiTest.java`
- `backend/README.md` (API contract), `ARCHITECTURE.md` (§7),
  `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, `DEVELOPMENT_LOG.md`

**Tests executed** (Temurin 21.0.13, PostgreSQL 16.16 via Testcontainers)

- `./mvnw verify`: **52 passed** (32 new API tests over real HTTP): create
  (201, `Location`, UUIDv7, ISO timestamp); `GET` equals the `POST` body
  exactly; optional columns; columns with spaces; 404 and non-UUID 400;
  duplicate 409 with one row stored; **8 concurrent creates of the same name
  → exactly one 201, the rest 409, one row**; 7 invalid names; length limit
  100/101; all missing fields reported; 4 invalid column names;
  prediction = target; unknown enum with allowed values; unknown field;
  malformed JSON without parser details; 415; sorted pagination; empty list;
  out-of-range and non-numeric paging.
- **Mutation check:** with `fail-on-unknown-properties: false`, the
  unknown-field test fails; configuration restored.
- Live run with `./mvnw spring-boot:test-run` and `curl`: create, duplicate
  409, list. No containers left running afterwards.

**Issues found and fixed during verification**

- Two tests failed on my error messages, "an UUID" and "a int", produced by
  a naive English-article heuristic. Replaced with explicit descriptions
  ("a UUID", "an integer").
- I had put a DTO-specific field-name mapping inside the shared exception
  handler; removed it and gave the cross-field check a self-describing
  property name (`predictionColumnDifferentFromTarget`) instead.
- Process: `set -e` did not stop a zsh script when an embedded Python edit
  failed. Nothing was committed by that script; edit scripts now exit
  explicitly on failure.

**Known limitation**

- The microsecond-precision test can only catch a regression on Linux: on
  macOS `Instant.now()` already has microsecond resolution. CI runs on Linux.

**Commit hash**

- `a62547a`

**Remaining work**

- 2.4 dataset upload, SHA-256 content-addressed file store, size limits.

**Open decisions**: license (MIT vs Apache-2.0); repository publication;
optional rename of the `io.driftwatch` package.

---

## 2026-11-21 — Milestone 2.2: PostgreSQL, Flyway and Testcontainers

**Feature implemented**

- Dependencies (versions managed by Spring Boot 4.2.0): `spring-boot-starter-data-jpa`
  (Hibernate 7.4), `spring-boot-starter-flyway` (Flyway 12.11) +
  `flyway-database-postgresql`, PostgreSQL JDBC 42.7.14; for tests,
  `spring-boot-testcontainers` and Testcontainers 2.0.5
  (`testcontainers-postgresql`, `testcontainers-junit-jupiter`).
- `V1__create_monitored_model.sql`: the only table the next task needs.
  UUID primary key (application-generated), unique and non-blank `name`,
  `task_type` restricted by a check constraint, optional target/prediction
  columns, `created_at` default.
- Configuration: `ddl-auto: validate`, `open-in-view: false`,
  `validate-on-migrate: true`; datasource from `SPRING_DATASOURCE_*`, with no
  password in the repository; readiness group includes `db`, liveness does
  not.
- `TestcontainersConfiguration` (`postgres:16.16-alpine`, exact tag, same
  digest as `16-alpine` at the time) and `TestDriftWatchApplication` for
  `./mvnw spring-boot:test-run` without a local PostgreSQL.

**Decisions**

- **One table, not the whole data model.** Creating all five tables from
  ARCHITECTURE.md now would put unused tables in the schema. Each feature
  adds its own migration.
- **Readiness includes the database, liveness does not**, so a database
  outage stops traffic but does not trigger restart loops.

**Finding: third-party Maven repositories**

- The first build logged HTTP 401 warnings from two private Redgate
  repositories. They are declared in `flyway-parent-12.11.0.pom`, and Maven
  queries every repository a dependency's POM declares. Nothing was
  downloaded from them, but builds should not depend on third-party
  repositories. `pom.xml` now redeclares both ids as disabled. Verified with
  an **empty local repository**: all 831 downloads came from Maven Central,
  with no warnings.

**Files changed**

- `backend/pom.xml`, `backend/src/main/resources/application.yml`
- `backend/src/main/resources/db/migration/V1__create_monitored_model.sql`
- `backend/src/test/java/io/driftwatch/backend/{TestcontainersConfiguration,TestDriftWatchApplication,DatabaseSchemaTest,ReadinessProbeTest,ActuatorEndpointsTest}.java`
- `backend/README.md`, `ARCHITECTURE.md` (§6), `CONTRIBUTING.md`,
  `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, `DEVELOPMENT_LOG.md`

**Tests executed** (Temurin 21.0.13, Docker 29.9.2, PostgreSQL 16.16)

- `./mvnw verify`: **20 passed** (10 new). Schema: Flyway history at V1;
  server version 16.x; exact columns, types and nullability; valid insert
  with timestamp; duplicate name, unknown task type, blank name, missing
  name and 101-character name each rejected by the intended constraint.
  Readiness: with the database stopped mid-test, readiness and overall
  health return 503 while liveness stays 200. The 10 existing endpoint tests
  now run against the container.
- **Mutation check:** with `db` removed from the readiness group, the
  readiness test fails (expected 503, got 200); configuration restored.
- `./mvnw spring-boot:test-run`: started a throwaway PostgreSQL, applied V1,
  readiness 200.
- No containers left running afterwards (Testcontainers cleans up).

**Environment note**

- The Docker daemon was not running at the start; I started Docker Desktop
  (`open -a Docker`) because the approved plan requires Testcontainers.

**Commit hash**

- `139fd24`

**Remaining work**

- 2.3 model registry API (`/api/v1/models`) with validation and Problem
  Details errors, using the `monitored_model` table.

**Open decisions**: license (MIT vs Apache-2.0); repository publication;
optional rename of the `io.driftwatch` package.

---

## 2026-11-21 — Milestone 2.1: backend scaffold

**Feature implemented**

- Maven project `backend/`: Spring Boot **4.2.0** (newest GA on Maven
  Central; 4.1.3 was the newest patch of the previous line), Java 21 via
  `java.version` (compiler `release` 21), `spring-boot-starter-webmvc` and
  `-actuator`.
- Maven wrapper 3.3.4, script-only (no binary jar committed), pinned to
  Maven **3.10.1** with `distributionSha256Sum`. Before pinning, the
  downloaded zip's SHA-512 was checked against Maven Central's published
  checksum; then the wrapper cache was cleared and a fresh download was
  verified against the pinned SHA-256.
- Actuator: only `health` and `info` are exposed; health hides details and
  has liveness/readiness probes; info shows build info only (no Java/OS
  details, no misleading fixed 1980 build time).
- Spotless (google-java-format 2.0.0, unused imports, sortPom) bound to
  `verify`.
- Mockito is loaded as a `-javaagent` through Surefire, removing the JDK
  warning about dynamically loaded agents (which future JDKs will block).
- `.github/workflows/backend.yml`: `./mvnw verify` on Temurin 21,
  `ubuntu-24.04`, read-only token, no persisted credentials, SHA-pinned
  `actions/checkout` v7.0.1 and `actions/setup-java` v6.3.0 (lightweight
  tag; commit SHA from `git ls-remote`).

**Files changed**

- `backend/pom.xml`, `backend/mvnw`, `backend/mvnw.cmd`,
  `backend/.mvn/wrapper/maven-wrapper.properties`
- `backend/src/main/java/io/driftwatch/backend/DriftWatchApplication.java`
- `backend/src/main/resources/application.yml`
- `backend/src/test/java/io/driftwatch/backend/ActuatorEndpointsTest.java`
- `.github/workflows/backend.yml`
- `.gitattributes`: LF everywhere, CRLF for `*.cmd`/`*.bat` (Windows needs
  it; `git diff --check` had flagged every line of `mvnw.cmd` as trailing
  whitespace because of the CR), LF for `mvnw` and `*.sh`
- `backend/README.md`, `README.md`, `ARCHITECTURE.md`,
  `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, `DEVELOPMENT_LOG.md`

**Tests executed** (Temurin 21.0.13, Maven 3.10.1 via the wrapper)

- `./mvnw verify`: **10 tests passed**, running the real application on a
  random port over HTTP: health UP without details; liveness and readiness
  probes; info with artifact and version but no time/Java/OS; 404 for `env`,
  `beans`, `configprops`, `heapdump`, `loggers`, `mappings`.
- Spotless check passes, and a deliberately misformatted file makes
  `spotless:check` fail; the file was then restored.
- Replayed the CI command with an empty local Maven repository: build
  success.
- Ran the packaged jar and called every endpoint with `curl` (output
  matched the tests).
- Workflow structure checked with Ruby's YAML parser (triggers, path
  filters, permissions, SHA pins, credentials, Java version).

**Not verified**

- Neither CI workflow has run on GitHub yet (repository not published).
- `actionlint`/`zizmor` still not run (blocked earlier by the session's
  permission policy).

**Commit hash**

- `0e04631`

**Remaining work**

- 2.2 PostgreSQL + Flyway baseline migration; Testcontainers setup. This
  needs a running Docker daemon for the integration tests.

**Open decisions**: license (MIT vs Apache-2.0); repository publication.

---

## 2026-11-21 — Milestone 1.10: CI for the analytics engine (Milestone 1 complete)

**Feature implemented**

- `.github/workflows/analytics.yml`: on pushes to `main` and pull requests
  touching `analytics/`, plus manual runs. Matrix: Python 3.12, 3.13, 3.14
  on `ubuntu-24.04`. Steps: install from the lock file, `pip check`,
  `ruff format --check`, `ruff check`, `mypy`, `pytest`.
- Hardening: read-only `contents` permission, `persist-credentials: false`,
  actions pinned to commit SHAs (`actions/checkout` v7.0.1,
  `actions/setup-python` v7.1.0; lightweight tags, so the tag SHA is the
  commit SHA, checked with `git ls-remote`), a 15-minute timeout and
  cancellation of superseded runs.
- `analytics/requirements-dev.lock`: universal lock of all runtime and dev
  dependencies (`uv pip compile --universal`), closing the reproducibility
  gap noted in 1.1. CI installs exactly the versions tested locally.

**Files changed**

- `.github/workflows/analytics.yml`, `analytics/requirements-dev.lock`
- `analytics/README.md` (setup, lock, CI), `CONTRIBUTING.md`, `README.md`
  (status), `ARCHITECTURE.md` (layout), `DEVELOPMENT_ROADMAP.md`,
  `DEVELOPMENT_LOG.md`. No changelog entry: contributor tooling, not a
  user-facing change.

**Tests executed**

- Replayed the CI steps exactly in fresh virtualenvs for **Python 3.12.15,
  3.13.15 and 3.14.10**: lock install, `pip check` clean, format, lint and
  strict mypy clean, **317 passed** on each. This is the first verification
  on 3.12 (the declared minimum) and 3.14.
- Workflow structure: parsed with Ruby's built-in YAML and checked triggers,
  identical path filters, permissions, matrix, SHA pins, credentials,
  working directory and timeout.

**Not verified**

- The workflow has **not run on GitHub**: there is no remote, and pushing
  needs maintainer approval. The local replay was on macOS/arm64, while CI
  uses Linux/x86-64 wheels.
- `actionlint` and `zizmor` were **not run**. Running them through `uvx`
  (download from PyPI and execute) was blocked by this session's permission
  policy, and I did not work around it. They can be run once they are
  approved or installed.

**Commit hash**

- `ae827f6` (workflow and lock file) + `5f6a08a` (README status correction)

**Remaining work**

- Milestone 2: Spring Boot backend, starting with 2.1 (Maven scaffold,
  Java 21, Spotless, Actuator health, CI job).
- First CI run on GitHub after the repository is pushed.

**Open decisions**: license (MIT vs Apache-2.0); when and where to push
the repository.

---

## 2026-11-21 — Milestone 1.9: no-drift controls and real-data tests

**Feature implemented** (tests only, no behaviour change)

- `tests/drift/test_no_drift_controls.py`: no-drift false-alarm checks on
  9 distribution shapes chosen to stress the noise floor's multinomial
  model (skewed, heavy-tailed, bimodal, tied, zero-inflated, rounded, 95/5,
  rare-tail and 60-category). Bound: at most 10 alarms in 120 trials.
- `tests/test_real_data.py`: breast cancer, diabetes (unscaled), iris and
  wine from scikit-learn's bundled files (offline). Random-halves controls;
  biased splits with an independent full-data KS test and Cohen's d as
  ground truth; type inference on raw real columns; missing values on real
  data; one full HTTP round trip on real data.
- scikit-learn 1.9 added as a **dev** dependency (tests only); it becomes a
  runtime dependency with performance metrics in Milestone 3. A mypy
  override covers only `sklearn.*`, which has no type information, and the
  tests load data through a typed helper that checks with `isinstance`.

**Method:** every bound was set after measuring, and the measurements are
written next to each assertion.

**Files changed**

- `analytics/tests/drift/test_no_drift_controls.py`, `analytics/tests/test_real_data.py`
- `analytics/pyproject.toml`, `analytics/README.md`
- `ML_MONITORING_DESIGN.md` (new §10.1 results), `DEVELOPMENT_ROADMAP.md`,
  `DEVELOPMENT_LOG.md`. No changelog entry: no user-facing change.

**Tests executed** (Python 3.13.15)

- `pytest`: 317 passed (21 new) in about 10 s.
- Exploration before writing assertions (300 trials per cell): stress shapes
  0–3.3% false alarms at 50 rows and 0–1.3% at 200 and 1,000; breast cancer
  halves 0/1,200; diabetes halves 6/440; wine halves 20/840.
- `ruff format --check .`, `ruff check .`, `mypy` (strict): clean.

**Findings**

- On the benign-vs-malignant split, `mean fractal dimension` is flagged
  (PSI 0.205, just over 0.2) although its mean is nearly unchanged
  (d = 0.03). Cohen's d alone is the wrong ground truth: PSI also reacts to
  changes in spread and shape. An independent full-data KS test confirms a
  modest real difference (p = 0.02), so the tests use KS evidence instead.
- The no-drift rate is highest (3.3%) for very skewed data at 50 rows, in
  line with the documented ~2% small-batch limitation.

**Issues found and fixed during verification**

- I first wrote a confusing seed expression that mentioned `hash()`, which
  is not stable across processes; replaced with fixed per-case seeds before
  running.
- Removed a fixture that claimed to check the datasets were offline but only
  inspected a module name; the docstring states the fact instead.
- mypy: scikit-learn has no type information (handled as above).

**Commit hash**

- `1c12c46`

**Remaining work**

- 1.10 GitHub Actions workflow for `analytics` (lint, type check, tests),
  which completes Milestone 1.

**Open decisions**: license (MIT vs Apache-2.0).

---

## 2026-11-21 — Milestone 1.8: `/v1/profile` and `/v1/drift` endpoints

**Feature implemented**

- `POST /v1/profile`: multipart `file` (CSV) + optional JSON `options`
  (overrides, exclude, profile config) → `{profile, issues}`.
- `POST /v1/drift`: multipart `profile` (JSON **file**) + `current` (CSV) +
  optional JSON `config` → engine versions, full config echo, row count,
  dataset summary (`drift_share`, `dataset_drift` at
  `DriftConfig.dataset_drift_share`, default 0.5), per-feature results,
  issues and warnings (engine version mismatch).
- RFC 9457 problem details for every error, with stable `type` URNs
  (`invalid-csv`, `empty-dataset`, `invalid-options`, `unprofilable-dataset`,
  `invalid-profile`, `invalid-config`, `schema-mismatch`, `upload-too-large`,
  `invalid-request`). Error lists are capped at 20 and never echo inputs.
- Upload limits: per-file `DRIFTWATCH_MAX_UPLOAD_BYTES` (default 100 MB), plus
  middleware that rejects an oversized `Content-Length` before the body is
  read. `Settings` is read from the environment and injectable in tests.
- Endpoints are synchronous so CPU-bound statistics run in FastAPI's thread
  pool. Added the `python-multipart` dependency.

**Design decision**

- The profile is uploaded as a file part. Checking Starlette's source showed
  ordinary form fields are capped at 1 MB. A profile stores up to 10,000
  sample values per numeric feature (about 180 KB each at the full sample);
  the 3,000-row, 3-numeric-feature test dataset already gives a 175 KB
  profile, and wider datasets would pass 1 MB.

**Files changed**

- `analytics/src/driftwatch_analytics/api/{errors,uploads,models,profile,drift}.py`
- `analytics/src/driftwatch_analytics/{main,settings}.py`
- `analytics/src/driftwatch_analytics/drift/evaluation.py` (`dataset_drift_share`)
- `analytics/tests/test_api.py`, `analytics/pyproject.toml`
- `analytics/README.md` (API contract), `ARCHITECTURE.md` (§7),
  `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, `DEVELOPMENT_LOG.md`

**Tests executed** (Python 3.13.15)

- `pytest`: 296 passed (35 new API tests). Profile success, options,
  issues with severity; 5 bad CSVs, 5 invalid options, malformed options
  JSON, unprofilable column, missing part; drift on unchanged data (exact
  summary), shifted features plus a missing-rate flag (exact attribution and
  summary), config echo, insufficient data, extra columns, schema mismatch,
  4 invalid and 1 tampered profile, invalid config, invalid current CSV,
  engine version warning, byte-identical repeated responses; per-file and
  `Content-Length` limits; settings from the environment; OpenAPI paths.
- Live check with `uvicorn` and `curl`: profile → drift round trip
  (1 sd shift on `age` flagged, PSI 0.88, nothing else flagged); 4.2 MB upload
  with a 2 MB limit → 413; malformed CSV → 422 problem response; no errors in
  the server log.
- `ruff format --check .`, `ruff check .`, `mypy` (strict): clean.

**Issues found and fixed during verification**

- A test expected a schema-violation warning on an *inferred* column, which
  cannot happen: numeric inference needs ≥ 95% parseable values, while a
  violation needs > 5% invalid. The test now forces the type with an
  override, which is the only way a reference column can violate its schema.
- During drafting the profile endpoint briefly had two duplicate CSV helpers,
  one untyped; replaced with one typed `read_csv_upload` before any commit.

**Known limitations**

- A chunked request without `Content-Length` is only bounded per file after
  it has been received (spooled to disk). The backend will enforce its own
  upload limits (Milestone 2).
- No authentication; the engine is meant to be reachable only by the backend.

**Commit hash**

- `11a7aed`

**Remaining work**

- 1.9 false-positive-rate and real-data tests (scikit-learn bundled datasets).
- 1.10 GitHub Actions workflow for `analytics`.

**Open decisions**: license (MIT vs Apache-2.0).

---

## 2026-11-21 — Milestone 1.7c: sample-size-aware noise floor

**Decision (approved by maintainer):** noise floor rather than a fixed
minimum batch size. Options and simulations were presented first; the fixed
minimum was rejected because it gives no verdict on small batches even when
drift is obvious.

**Feature implemented**

- `drift.noise.noise_floor`: seeded parametric bootstrap. Draws 500 pairs of
  reference and current histograms from the reference proportions at the
  real sample sizes and returns the 99th percentile of the statistic.
- PSI and JS now flag only above `effective_threshold = max(threshold,
  noise_floor)`. Results gained `noise_floor` and `effective_threshold`.
  `NoiseFloorConfig` (quantile, simulations, seed) is part of both method
  configs; `noise_floor=None` restores the fixed threshold.
- Vectorised PSI helper (`_psi_rows`) and JS helper (`_js_rows`) so the
  simulations are fast (~1 ms per feature).
- `scripts/sample_size_policy.py`: reproduces the policy table using the
  project's own drift functions; `scripts/` added to the mypy targets.

**Files changed**

- `analytics/src/driftwatch_analytics/drift/{noise,models,numeric,categorical,evaluation,__init__}.py`
- `analytics/tests/drift/{test_noise_floor,test_numeric}.py`
- `analytics/scripts/sample_size_policy.py`, `analytics/pyproject.toml`
- `analytics/README.md`, `ML_MONITORING_DESIGN.md` (new §3.4; §3.1, §4.1,
  §7 updated), `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, `DEVELOPMENT_LOG.md`

**Tests executed** (Python 3.13.15)

- `pytest`: 261 passed (22 new). The floor shrinks as the batch grows;
  large batches use the fixed threshold; small batches raise it;
  determinism; constant reference; disabling the floor. **False alarms over
  300 seeded no-drift trials at 30/50/100 rows**: measured PSI 2, 4 and 3
  out of 300 and JS 5, 3 and 3 out of 300 (bound: ≤ 9, the 99.9% binomial
  limit for a 1% rate); the fixed threshold flags over 30% at 30–50 rows.
  **Power**: a 1 sd shift is detected in ≥ 70% / 95% / 99% of trials at
  50 / 100 / 500 rows; a strong category shift in ≥ 90% at 50 rows; a
  0.5 sd shift at 2,000 rows has the same verdict with and without the floor.
- All 239 existing tests passed unchanged with the floor enabled.
- `scripts/sample_size_policy.py` (200 trials, fresh reference per trial):
  no-drift false alarms 0–2% at all sizes vs. 44–72% fixed at 30–50 rows;
  table copied into the design doc §3.4.
- `ruff format --check .`, `ruff check .`, `mypy` (strict, now including
  `scripts/`): clean.

**Limitations recorded**

- Slightly above 1% (about 2%) at 30–50 rows, because the multinomial
  model ignores noise in the estimated bin edges.
- Small batches can only reveal large changes (0.5 sd shift caught 28% of
  the time at 50 rows).

**Commit hash**

- `62b0c59`

**Remaining work**

- 1.8 `/v1/profile` and `/v1/drift` endpoints with request validation and
  API tests.

**Open decisions**: license (MIT vs Apache-2.0).

---

## 2026-11-21 — Milestone 1.7b: per-feature evaluation with data-quality flags

**Feature implemented**

- `drift.evaluate_batch(profile, report, config)`: one `FeatureDriftResult`
  per monitored feature, in schema order, combining validation, profile and
  drift methods.
- `FeatureStatus` (`evaluated`, `insufficient_data`) and `QualityFlag`
  (`schema_violation`, `missing_rate_change` > 5 points, `constant_in_reference`,
  `unseen_categories`). `drift_detected` covers distribution drift only.
- `DriftConfig` groups the numeric and categorical configs,
  `min_valid_count` (30, a placeholder for 1.7c) and `max_missing_rate_change`.
- Rejects invalid reports and reports built from a different schema.

**Files changed**

- `analytics/src/driftwatch_analytics/drift/{evaluation,__init__}.py`
- `analytics/tests/drift/test_evaluation.py`
- `analytics/README.md`, `ML_MONITORING_DESIGN.md` (§7),
  `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, `DEVELOPMENT_LOG.md`

**Tests executed** (Python 3.13.15)

- `pytest`: 239 passed (16 new), all end to end through CSV → schema →
  profile → validation → evaluation: clean batch; drift attributed to exactly
  the shifted features; 20% injected missing values flagged without drift;
  4% not flagged; 10% unparseable values flagged; unseen category flagged;
  insufficient data with quality flags still reported; configurable minimum;
  constant reference; boolean feature; excluded columns; invalid and
  mismatched reports rejected; JSON round trip; determinism.
- `ruff format --check .`, `ruff check .`, `mypy` (strict): clean (one
  mypy error from an untyped `**kwargs` construction fixed before commit).

**Commit hash**

- `ef2cd9c`

**Remaining work**

- 1.7c minimum-sample-size policy; awaiting maintainer decision.

**Open decisions**: sample-size policy (1.7c); license (MIT vs Apache-2.0).

---

## 2026-11-21 — Milestone 1.7a: normalised Wasserstein distance

Task 1.7 is split into 1.7a (this), 1.7b (per-feature evaluation and
data-quality flags) and 1.7c (minimum-sample-size policy), because 1.7c is a
statistical policy decision that needs maintainer approval.

**Feature implemented**

- `NumericDriftResult.wasserstein_normalized`: Wasserstein-1 distance between
  the profile sample and the current values, divided by the reference sd.
  `None` for a constant reference. Reported only.

**Files changed**

- `4163004`: `analytics/src/driftwatch_analytics/drift/{models,numeric}.py`,
  `analytics/tests/drift/test_numeric.py`, `ML_MONITORING_DESIGN.md` (§3.3),
  `analytics/README.md` (whitespace only, see below)
- Follow-up docs commit: `analytics/README.md`, `CHANGELOG.md`,
  `DEVELOPMENT_ROADMAP.md`, `DEVELOPMENT_LOG.md`

**Tests executed** (Python 3.13.15)

- `pytest`: 223 passed (6 new): equals the shift in reference sds for shifts
  0 to 2; unchanged under rescaling (×1000); matches SciPy; `None` for a
  constant reference.
- `ruff format --check .`, `ruff check .`, `mypy` (strict): clean.

**Process issue (my mistake)**

- The documentation script failed partway because `ruff format` also
  reformats Python code blocks inside `analytics/README.md`, so an exact-text
  edit did not match. The shell steps were not chained to stop on failure,
  so `4163004` was committed with the code, tests and design doc but without
  the README, changelog, roadmap and log updates; it also contains ruff's
  whitespace-only re-alignment of README code comments. Existing commits are
  not amended, so the missing documentation is added in a separate `docs:`
  commit. Fix going forward: commit scripts run with `set -e`.

**Commit hash**

- `4163004` (feature) + `2144b9c` (docs follow-up)

**Remaining work**

- 1.7b per-feature evaluation with data-quality flags.
- 1.7c minimum-sample-size policy.

**Open decisions**: license (MIT vs Apache-2.0).

---

## 2026-11-21 — Milestone 1.6: categorical drift (Jensen–Shannon and chi-square)

**Feature implemented**

- `drift.categorical_drift(profile, labels, config)`: aligns reference and
  current counts on ordered buckets, computes Jensen–Shannon distance
  (base 2; sets `drift_detected`, threshold 0.1) and a chi-square test of
  homogeneity (reported only). Returns `CategoricalDriftResult` with
  per-bucket proportions, unseen categories (capped list plus total count),
  `reference_truncated`, pooled categories and warnings.
- `drift.pool_rare_buckets`: deterministic pooling so every expected count
  is ≥ 5, using `C_j ≥ 5·N/min(R)` for 2 × k tables.
- Refactor: `profiling.category_labels` is now the single conversion of
  parsed values to labels (booleans to `"true"`/`"false"`), used by the
  profile builder and by drift detection. Existing tests passed unchanged
  after the refactor.

**Files changed**

- `analytics/src/driftwatch_analytics/drift/{__init__,models,categorical}.py`
- `analytics/src/driftwatch_analytics/profiling/{__init__,builder,categories}.py`
- `analytics/tests/drift/test_categorical.py`
- `analytics/README.md`, `ML_MONITORING_DESIGN.md` (§4.1, §4.2),
  `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, `DEVELOPMENT_LOG.md`

**Tests executed** (Python 3.13.15)

- `pytest`: 217 passed (25 new). JS against an independent implementation of
  the definition; chi-square against SciPy on the same table; identical
  distributions (JS 0, p = 1); disjoint categories (JS 1); no drift not
  flagged; proportion shift detected; JS increasing with shift size;
  large-sample caveat (chi-square significant, JS not); unseen categories
  in complete vs. truncated profiles (truncated: no false drift on identical
  data); capped unseen report; three pooling cases; skipped test on tiny
  batches; **200 no-drift trials**: 0 JS false alarms, chi-square
  rejections within the expected binomial range; boolean feature end to end
  (validate → labels → drift); JSON round trip; determinism; invalid input
  and config.
- `ruff format --check .`, `ruff check .`, `mypy` (strict): clean.

**Issues found and fixed during verification**

- Three pooling tests were wrong; the code was right. In each, the rare
  categories combined still had expected counts below 5 (e.g. 4 rare rows
  against a 5,000-row reference gives an expected count of 3.3), so
  absorbing another category was correct. The tests now use tables whose
  intended outcome is what the statistics require, with the arithmetic in
  comments.

**Finding that affects the design**

- Simulated JS false-alarm rates under no drift (4 categories): 85% at 30
  rows per side, 71% at 50, 14% at 200, under 1% from about 500. Recorded in
  §4.1 alongside the PSI finding from 1.5; task 1.7 must address minimum
  sample size for both methods.

**Commit hash**

- `86d70a8`

**Remaining work**

- 1.7 Wasserstein, data-quality flags and a minimum-sample-size policy that
  keeps no-drift false alarms low.

**Open decisions**: license (MIT vs Apache-2.0).

---

## 2026-11-21 — Milestone 1.5: numeric drift (PSI and KS)

**Feature implemented**

- `drift.population_stability_index`: PSI over bin proportions, ε-replacement
  of zero proportions.
- `drift.numeric_drift(profile, current_values, config)`: bins current values
  with the shared `profiling.binning` rule, computes PSI (sets
  `drift_detected`, threshold 0.2) and `scipy.stats.ks_2samp` against the
  profile's seeded sample (reported only). Returns a frozen Pydantic
  `NumericDriftResult` with per-bin proportions for charts.
- Added SciPy 1.18 (runtime) and scipy-stubs (dev).

**Files changed**

- `analytics/src/driftwatch_analytics/drift/{__init__,models,numeric}.py`
- `analytics/tests/drift/{__init__,test_numeric}.py`
- `analytics/pyproject.toml`, `analytics/README.md`
- `ML_MONITORING_DESIGN.md` (§3.1 reference points), `DEVELOPMENT_ROADMAP.md`,
  `CHANGELOG.md`, `DEVELOPMENT_LOG.md`

**Tests executed** (Python 3.13.15)

- `pytest`: 192 passed (27 new). PSI against a hand-computed value,
  symmetry, ε handling; no-drift PSI within 5× the theoretical noise; mean
  shifts with PSI ≈ d² (0.25 not flagged, 0.5 and 1.0 flagged); PSI
  increasing with shift size; variance change; a 0.1 sd shift with KS
  p < 0.001 but PSI not flagged (large-sample caveat); out-of-range values;
  multiplicative change on a log-normal feature; **200 repeated no-drift
  trials**: 0 PSI false alarms, and KS rejections at α = 0.05 within the
  binomial range expected for uniform p-values; constant reference; capped
  KS sample; custom threshold; determinism; invalid input and config.
- `ruff format --check .`, `ruff check .`, `mypy` (strict): clean.

**Issues found and fixed during verification**

- Two of my test expectations were wrong; the code was right:
  - a constant `5.0` column is inferred as an integer-coded categorical, so
    the test now overrides it to numeric;
  - I expected ×1.3 on a log-normal feature to be flagged, but it is only a
    0.33 sd shift in log space (PSI ≈ 0.09). The test now checks the
    `(ln k / σ)²` relationship for ×1.3 (not flagged) and ×2 (flagged), and
    the relationship is documented in the design doc.

**Finding that affects the design**

- While documenting PSI noise I simulated 2,000 no-drift trials with 50 rows
  on each side: mean PSI 0.48 and an 85% false-alarm rate at the 0.2
  threshold. Empty bins make the ε term dominate. The design's 30-row
  minimum (§7) is far too low for PSI. Recorded in the design doc and the
  roadmap item for 1.7, where the minimum (or a sample-size-aware threshold)
  will be chosen with tests.

**Commit hash**

- `231136a`

**Remaining work**

- 1.6 categorical drift: Jensen–Shannon distance and chi-square.

**Open decisions**: license (MIT vs Apache-2.0).

---

## 2026-11-21 — Milestone 1.4: reference profile builder

**Feature implemented**

- `profiling.binning`: `quantile_edges`, `assign_bins`, `bin_counts`, the
  single implementation of the right-closed quantile bin rule with open
  outer bins and merged duplicate edges.
- `profiling.models`: Pydantic `ReferenceProfile`, `NumericProfile`,
  `CategoricalProfile`, `ProfileConfig`. Frozen, `extra="forbid"`, with
  consistency validators so corrupted stored profiles are rejected on load.
- `profiling.builder.build_reference_profile`: validates the reference
  against its schema, then profiles each monitored column. Booleans are
  stored as `"true"`/`"false"` categories; high cardinality is cut to the top
  `max_categories` plus `other_count`; samples use a per-feature RNG seeded by
  `(seed, crc32(name))`.
- Declared `pydantic` as a direct dependency (it was only transitive via
  FastAPI, but is now imported directly).

**Files changed**

- `analytics/src/driftwatch_analytics/profiling/{__init__,binning,models,builder}.py`
- `analytics/tests/profiling/{__init__,test_binning,test_builder}.py`
- `analytics/pyproject.toml`, `analytics/README.md`
- `ML_MONITORING_DESIGN.md` (§3.1, §8), `ARCHITECTURE.md` (D2, D3 status),
  `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, `DEVELOPMENT_LOG.md`

**Tests executed** (Python 3.13.15)

- `pytest`: 165 passed (40 new). Binning: equal-frequency bins, right-closed
  boundaries, out-of-range values, ties, constant data, invalid input.
  Builder: stats against pandas, sampling cap without replacement,
  high-cardinality cut-off and tie-breaking, booleans, integer-coded
  categories, constant columns, excluded columns. Determinism: equal
  profiles for equal inputs, seed affects only the sample, a feature's
  sample is independent of other columns, byte-identical JSON from two
  separate Python processes. Load validation: JSON round trip plus 11
  corrupted-profile cases, including an invalid embedded schema.
- `ruff format --check .`, `ruff check .`, `mypy` (strict): clean.

**Issues found and fixed during verification**

- A boolean test used `"maybe"` in the reference, so inference (correctly)
  did not infer boolean. The test was wrong; it now sets the type explicitly.
- mypy: `PROFILE_FORMAT_VERSION` was inferred as `int`, not `Literal[1]`;
  declared as `Final`.
- A sampling assertion was too weak (an `or` made it near-vacuous); it now
  checks the sample is distinct and drawn from the real values.

**Commit hash**

- `b6211ff`

**Remaining work**

- 1.5 numeric drift: PSI and KS, using `profiling.binning` and the stored
  sample.

**Open decisions**: license (MIT vs Apache-2.0).

---

## 2026-11-21 — Milestone 1.3b: batch validation against a schema

**Feature implemented**

- `schema.validate_batch` returns a `BatchValidationReport`: row count,
  per-column `ColumnValidation` (missing/invalid counts and rates, schema
  violation flag), structured `ValidationIssue`s with codes and severities,
  and the parsed typed values for later drift stages.
- Only a missing *monitored* column is an error. Extra columns, missing
  excluded columns, empty batches and invalid-value rates above
  `max_invalid_rate` (default 5%) are warnings, so healthy features are still
  monitored.

**Files changed**

- `analytics/src/driftwatch_analytics/schema/{validation,__init__}.py`
- `analytics/tests/schema/test_validation.py`
- `analytics/README.md`, `ML_MONITORING_DESIGN.md` (§7 table),
  `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, `DEVELOPMENT_LOG.md`

**Tests executed** (Python 3.13.15)

- `pytest`: 125 passed (19 new). Covers a clean batch, a drifted but
  well-formed batch (still valid), missing monitored and excluded columns,
  extra columns, column order, exact missing rates, the 5% invalid boundary
  on both sides (25 vs. 26 of 500), invalid rate measured on non-missing
  values only, boolean validation, unseen categories not treated as errors,
  empty and all-missing batches, parsed values, custom threshold,
  determinism.
- `ruff format --check .`, `ruff check .`, `mypy` (strict): clean.

**Commit hash**

- `c4dc3bb`

**Remaining work**

- 1.4 reference profile builder (quantile bins, category counts, seeded
  sample) with determinism tests.

**Open decisions**: license (MIT vs Apache-2.0).

---

## 2026-11-21 — Milestone 1.3a: CSV reading and schema inference

Task 1.3 is split in two commits: inference (this entry) and batch
validation (1.3b), so each can be reviewed and tested on its own.

**Feature implemented**

- `schema.read_csv_text`: strict UTF-8 CSV reading with Python's `csv`
  module; rejects blank or duplicate headers, ragged rows, invalid UTF-8 and
  unterminated quotes.
- `schema.parse_column`: per-type parsing with separate missing and invalid
  masks; integer-coded categoricals normalised (`3.0` → `3`).
- `schema.infer_schema`: ordered inference rules, overrides, exclusions,
  identifier detection, configurable thresholds (`InferenceConfig`).

**Design decision**

- Did not use `pandas.read_csv`: probing showed it silently pads short rows
  with empty values and renames duplicate or blank headers (`a.1`,
  `Unnamed: 1`). Python's `csv` module is slower (pure Python) but lets
  malformed files fail loudly. Fine under the v1 upload cap; revisit if
  profiling shows a problem.

**Files changed**

- `analytics/src/driftwatch_analytics/schema/{__init__,csv_reader,parsing,types,inference}.py`
- `analytics/tests/schema/{__init__,test_csv_reader,test_parsing,test_inference}.py`
- `analytics/README.md`, `ML_MONITORING_DESIGN.md` (§4.3, §7 made precise),
  `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`, `DEVELOPMENT_LOG.md`

**Tests executed** (Python 3.13.15)

- `pytest`: 106 passed (47 new). Covers CSV edge cases (quoted commas and
  newlines, BOM, CRLF, header-only, 7 malformed inputs), missing tokens vs.
  invalid values, `inf` and `1,000` invalid, ISO-only dates, integer-coded
  normalisation incl. overflow guard, every inference rule and its boundary
  (95% numeric threshold tested on both sides), overrides, exclusions,
  determinism, and a CSV round trip of the synthetic dataset.
- `ruff format --check .`, `ruff check .`, `mypy` (strict): clean.

**Issues found and fixed during verification**

- `np.floor` on a Series is typed `Any` in the stubs (mypy `no-any-return`);
  replaced with `numbers % 1 == 0`.
- Added a guard so huge values like `1e300` are not treated as integers
  (they would overflow `int64`).

**Commit hash**

- `2056842`

**Remaining work**

- 1.3b validate current batches against a schema (missing/extra columns,
  invalid rates, schema violations).

**Open decisions**: license (MIT vs Apache-2.0).

---

## 2026-11-21 — Milestone 1.2: synthetic data generator with drift injection

**Feature implemented**

- `driftwatch_analytics.synthetic`: validated feature specs
  (`NormalFeature`, `LogNormalFeature`, `CategoricalFeature`), a
  `generate_dataset` function and a sample `LOAN_APPLICANT_FEATURES` scenario.
- Drift injectors that return copies: `shift_mean`, `scale_std`,
  `resample_categories` (supports unseen categories, keeps missing positions),
  `inject_missing` (exact count).
- Added runtime dependencies NumPy 2.5 and pandas 3.1; dev dependency
  pandas-stubs for strict mypy.

**Files changed**

- `analytics/src/driftwatch_analytics/synthetic/{__init__,specs,generator,drift}.py`
- `analytics/tests/synthetic/{__init__,test_specs,test_generator,test_drift}.py`
- `analytics/pyproject.toml`, `analytics/README.md`
- `ML_MONITORING_DESIGN.md`, `DEVELOPMENT_ROADMAP.md`, `CHANGELOG.md`,
  `DEVELOPMENT_LOG.md`

**Tests executed** (Python 3.13.15)

- `pytest` — 59 passed (54 new): same seed gives identical data, different
  seeds differ; dtypes and shape; sample moments and category proportions
  within 5 standard errors of the spec; exact effects of each injector; inputs
  never mutated; missing values preserved; invalid arguments rejected.
- `ruff format --check .`, `ruff check .`, `mypy` (strict): clean after fixes.
- Manual: generated the same dataset in two separate processes; SHA-256 of
  the CSV output was identical.

**Issues found and fixed during verification**

- ruff: long lines in the tests; fixed with `ruff format`.
- mypy: `iloc` indexing with `columns.get_loc` failed strict typing in
  `inject_missing`; replaced it with a boolean mask and `Series.mask`.

**Commit hash**

- `35c5b9a`

**Remaining work**

- 1.3 schema inference and validation.

**Open decisions**: license (MIT vs Apache-2.0); Git author name (optional).

---

## 2026-11-21 — Milestone 1.1: analytics engine scaffold

**Feature implemented**

- Python package `driftwatch-analytics` (src layout, `pyproject.toml`).
- FastAPI app factory and `GET /health` returning status and engine version.
  The engine version is read from package metadata so the version recorded
  with monitoring runs has one source of truth.
- Tooling: pytest (warnings as errors, strict markers/xfail), ruff
  (format + lint rules E/W/F/I/B/UP/N/SIM/RUF), mypy in strict mode.

**Files changed**

- `analytics/pyproject.toml`
- `analytics/src/driftwatch_analytics/{__init__,_version,main}.py`
- `analytics/src/driftwatch_analytics/api/{__init__,health}.py`
- `analytics/tests/{conftest,test_health}.py`
- `analytics/README.md`, `CONTRIBUTING.md`, `DEVELOPMENT_ROADMAP.md`,
  `CHANGELOG.md`, `DEVELOPMENT_LOG.md`

**Tests executed** (Python 3.13.15, fresh virtualenv)

- `pytest` — 5 passed (health contract, version source, 405 on POST,
  404 on unknown route, OpenAPI schema).
- `ruff format --check .`, `ruff check .`, `mypy` (strict) — all clean.
- Manual: started `uvicorn` and called `/health` → `{"status":"ok","engine_version":"0.1.0.dev0"}`.

**Issue found and fixed during verification**

- Starlette 1.10 deprecates `httpx` for its test client in favour of
  `httpx2`; because pytest treats warnings as errors the suite failed at
  import. Switched the dev dependency to `httpx2` instead of silencing the
  warning.

**Commit hash**

- `8caa76b`

**Remaining work**

- 1.2 seeded synthetic dataset generator with drift injection.
- Dependencies use compatible-release ranges (`~=`), not a lock file; exact
  pinning for CI is planned with task 1.10.

**Open decisions** — unchanged from the previous entry (license, Git author
name). Build order confirmed: analytics first.

---

## 2026-11-21 — Milestone 0: project foundation

**Feature implemented**

- Initialised the Git repository (`main` branch).
- Wrote the architecture, ML monitoring design, roadmap, contribution guide,
  changelog and this log.
- Created the module directories (`analytics/`, `backend/`, `frontend/`),
  each with a README describing its scope and planned dependencies.
- Added root `.gitignore` and `.editorconfig`.

**Files changed**

- `README.md`, `ARCHITECTURE.md`, `ML_MONITORING_DESIGN.md`,
  `DEVELOPMENT_ROADMAP.md`, `DEVELOPMENT_LOG.md`, `CHANGELOG.md`,
  `CONTRIBUTING.md`
- `analytics/README.md`, `backend/README.md`, `frontend/README.md`
- `.gitignore`, `.editorconfig`

**Tests executed**

- No application code exists yet, so there are no unit tests.
- Documentation checks: every relative Markdown link and anchor resolves to an
  existing file/heading (scripted check).
- Secret scan of staged files (keywords: password, secret, token, api key,
  private key) — no matches other than documentation prose.
- Confirmed IDE files (`.idea/`) and local tool config (`.mcp.json`) are
  ignored and not staged.

**Commit hash**

- `370c809`

**Remaining work**

- Milestone 1, task 1.1: scaffold the `analytics` Python project.

**Open decisions (need maintainer approval)**

1. **License** — MIT (simple, permissive) or Apache-2.0 (permissive, with an
   explicit patent grant). No license file is added until this is decided.
2. **Git author name** — the global `user.name` is not set; Git derived a name
   from the system account for this commit. Set it with
   `git config --global user.name "Your Name"` for future commits.
3. ~~**Build order**~~ — confirmed by maintainer: analytics first.
