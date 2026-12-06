# Changelog

All notable changes to this project are documented here.
The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project will use [Semantic Versioning](https://semver.org/) from its
first release.

## [Unreleased]

### Added

- `frontend`: dashboard scaffold (Vite, React, TypeScript strict, ESLint,
  Prettier, Vitest) with a dev-server proxy to the backend and a CI workflow.
- `frontend`: typed API client for every backend endpoint, with errors as
  typed problems (`ProblemError`, `UnavailableError`,
  `UnexpectedResponseError`), tested against recorded real responses.
- `frontend`: models list (paged, page in the URL) and model detail page
  (configured columns, reference schema with roles and exclusions,
  performance baseline, recent runs), with loading, empty and error states.
- `frontend`: run detail page: status polled while a run is in progress,
  input-feature and prediction drift shown separately, warnings, and
  per-feature results (statistic, effective threshold, noise floor, missing
  rates, flags) with an "only drifted" filter; failed runs show the problem
  kind and message.
- `analytics`: numeric drift results include the reference profile's
  `bin_edges`, so the compared bins can be labelled.
- `frontend`: reference vs. current distribution chart per feature on the run
  page (quantile bins or categories, new categories marked), with the values
  as a table.
- `backend`: `GET /api/v1/models/{id}/feature-history?feature=` returns one
  feature's stored results across the same page of runs as the run history.
- `frontend`: run history page per model: input drift share and one
  feature's drift statistic (the prediction by default) over time against
  their thresholds, with the runs table, paged together.
- MIT license; security policy; GitHub issue and pull request templates.

- Project documentation: architecture, ML monitoring design, roadmap,
  development log and contribution guide.
- Repository structure for `analytics`, `backend` and `frontend` modules.
- `analytics`: FastAPI service scaffold with a `GET /health` endpoint that
  reports the engine version.
- `analytics`: seeded synthetic dataset generator with drift injection
  (mean shift, spread change, category shift incl. unseen categories,
  missing values).
- `analytics`: strict CSV reading and schema inference (numeric, categorical,
  boolean, datetime) with type overrides, column exclusion and
  identifier detection.
- `analytics`: batch validation against a schema with structured issues
  (missing/extra columns, schema violations, empty batch) and per-column
  missing and invalid rates.
- `analytics`: deterministic reference profiles (quantile bins, category
  counts, seeded per-feature samples) that serialise to JSON and are
  re-validated when loaded.
- `analytics`: numeric drift detection using PSI on the profile's quantile
  bins (drift flag) with a two-sample KS test and normalised Wasserstein
  distance reported alongside.
- `analytics`: categorical drift detection using Jensen–Shannon distance
  (drift flag) with a chi-square test reported alongside; rare categories
  are pooled for the test, and unseen categories are reported.
- `analytics`: per-feature batch evaluation combining drift results with
  data-quality flags (schema violation, missing-rate change, constant
  reference feature, unseen categories) and an insufficient-data status.
- `analytics`: sample-size-aware noise floor for PSI and Jensen–Shannon. Drift
  is flagged only above `max(threshold, 99th percentile of no-drift noise)`,
  which keeps false alarms on small batches at about 1–2%.
- `analytics`: `POST /v1/profile` and `POST /v1/drift` endpoints with
  multipart uploads, a dataset-level drift summary, upload size limits
  (`DRIFTWATCH_MAX_UPLOAD_BYTES`) and RFC 9457 problem-details errors.
- `backend`: Spring Boot 4.2 application (Java 21) with health, liveness,
  readiness and build-info endpoints; other Actuator endpoints stay unexposed.
- `backend`: PostgreSQL persistence with Flyway migrations (V1: model registry
  table); readiness reports `503` when the database is unreachable.
- `backend`: model registry API (`POST`/`GET /api/v1/models`,
  `GET /api/v1/models/{id}`) with validation, race-safe unique names and
  RFC 9457 problem-details errors.
- `backend`: content-addressed dataset file storage (SHA-256, streaming,
  size limit, read-only files) configured with
  `DRIFTWATCH_DATASETS_STORAGE_ROOT` and `DRIFTWATCH_DATASETS_MAX_UPLOAD_SIZE`.
- `backend`: analytics engine client with connect/read timeouts
  (`DRIFTWATCH_ANALYTICS_BASE_URL`) and distinct rejected / unavailable /
  protocol errors; contract against the real engine checked in CI.
- `backend`: reference registration, `POST`/`GET /api/v1/models/{id}/reference`:
  uploads a CSV, profiles it with the engine and returns the inferred schema;
  engine rejections reach the client with the engine's problem type.
- `backend`: monitoring run lifecycle (`PENDING → RUNNING → SUCCEEDED/FAILED`)
  on a bounded executor (`DRIFTWATCH_RUNS_CONCURRENCY`,
  `DRIFTWATCH_RUNS_QUEUE_CAPACITY`); runs are pinned to the reference current
  at submission, store the engine's full result or a failure reason, and runs
  left unfinished by a restart are marked failed at startup.
- `backend`: runs API: `POST /api/v1/models/{id}/runs` (`202 Accepted`,
  optional `config`) and `GET /api/v1/runs/{runId}` (status, result summary
  or error); problem types `reference-required` (409), `run-not-found` (404)
  and `run-capacity-exceeded` (503 with `Retry-After`).
- `backend`: run results: `GET /api/v1/runs/{runId}/features` (the engine's
  per-feature results, optional `drifted` filter; `409 run-not-succeeded`
  before a run succeeds) and `GET /api/v1/models/{id}/runs` (paginated run
  history, newest first).
- `analytics`: prediction and target columns (`task_type`,
  `prediction_column`, `target_column` in `ProfileOptions`). The prediction
  is always monitored, typed by task (probabilities numeric, class labels
  categorical) and reported as `summary.prediction_drift`, separately from
  input drift; the target is kept but not drift-tested, and may be absent
  from current batches. Existing profiles keep working.
- `backend`: reference registration sends the model's task type and
  prediction/target columns to the engine (clients cannot override them in
  `options`), and the reference's columns show their `role`.
- `analytics`: `record_id_column` option and `POST /v1/performance`, which
  joins late ground-truth labels to a batch by record id and reports the join
  (`join_rate` and counts of every kind of gap); duplicate ids are rejected
  (`duplicate-record-ids`) without echoing them.
- `backend`: `recordIdColumn` on models (Flyway V5), sent when profiling;
  `POST`/`GET /api/v1/runs/{runId}/labels` uploads ground-truth labels for a
  run and stores the engine's join report (`labels-not-found` 404).
- `analytics`: performance metrics on joined labels in `/v1/performance`:
  accuracy, precision, recall, F1 and ROC AUC (binary), accuracy and macro /
  weighted F1 (multiclass), MAE, RMSE and R² (regression); configurable
  minimum rows, probability threshold and positive label; undefined metrics
  are `null`. The target column is now typed by the task.
- `backend`: each labels upload stores and returns the engine's performance
  metrics and the configuration it applied (Flyway V6); optional `config`
  (`positive_label`, `probability_threshold`, `min_evaluated`).
- `analytics`: performance baseline (the model's metrics on its reference
  data, stored in the profile) and degradation flags in `/v1/performance`:
  each metric is compared with the baseline and flagged when worse by more
  than `degradation_tolerance` (default 5% relative).
- `backend`: each labels upload stores and returns the degradation result
  (Flyway V7), and references show their `performanceBaseline`.
- Container images for `analytics`, `backend` and `frontend`: multi-stage
  builds, base images pinned by digest, non-root users, health checks. The
  dashboard image serves the app with nginx (client-side routes, security
  headers) and forwards `/api/` to the backend. `analytics/requirements.lock`
  pins the runtime dependencies with hashes for the image.
- `scripts/docker-smoke-test.sh` and an `images` CI workflow: the three images
  are built and checked working together with PostgreSQL.
- `docker-compose.yml` and `.env.example`: the full stack (PostgreSQL, engine,
  backend, dashboard) with one command. Only the dashboard is published, on
  `127.0.0.1` by default; data in named volumes; the database password is
  required and has no default; containers cannot gain privileges, and the
  three DriftWatch containers drop all capabilities. README quick start.
- `scripts/docker-smoke-test.sh` now starts the Compose stack (separate
  project and volumes) and also checks published ports and that data
  survives `down` and `up`.
- `analytics`: `python -m driftwatch_analytics.demo` loads two demo models
  (`credit-risk`, `delivery-time`) with weekly batches that drift in known
  ways, a failed run, missing values, an unseen category, concept drift and
  labels, through the backend's API, from the seeded synthetic generator.
  Run it with `docker compose exec analytics ...`; it skips models that
  already exist.
- `deploy/demo/`: a public, read-only demo deployment: Caddy in front of the
  Compose stack with automatic HTTPS, letting only `GET` and `HEAD` through
  (`403 read-only-demo` otherwise), and a guide for an Oracle Cloud Always
  Free instance. CI checks its configuration.

### Fixed

- The dashboard image failed to build from a clean checkout (it copied the
  empty, untracked `public/` directory).
- `backend`: a missing required query parameter is now an `invalid-parameter`
  problem like other parameter errors, instead of Spring's untyped default.
