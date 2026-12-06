# Development Roadmap

Legend: ✅ completed · 🔄 in progress · ⏳ pending

Each task is meant to be one small, independently testable change (usually
one commit). Milestones are ordered by dependency: the statistical engine is
built first because it is the core of the project and can be tested without
any other component.

## Milestone 0 — Foundation ✅

- ✅ Inspect repository, initialise Git
- ✅ Architecture, monitoring design, roadmap, contribution guide
- ✅ Directory structure for `analytics/`, `backend/`, `frontend/`
- ✅ Root `.gitignore` and `.editorconfig`

## Milestone 1 — Analytics engine (Python) ✅

Depends on: nothing.

- ✅ 1.1 Project scaffold: `pyproject.toml`, FastAPI app with `/health`,
  pytest, ruff (lint + format), mypy
- ✅ 1.2 Seeded synthetic dataset generator with drift injection
  (mean shift, variance change, category shift, missing values)
- ✅ 1.3 Schema inference and validation (types, missing, invalid values)
  - ✅ 1.3a Strict CSV reading, value parsing, schema inference
  - ✅ 1.3b Validate current batches against a schema
- ✅ 1.4 Reference profile builder (quantile bins, category counts, seeded
  sample) + determinism tests
- ✅ 1.5 Numeric drift: PSI and KS
- ✅ 1.6 Categorical drift: Jensen–Shannon and chi-square (rare-category
  grouping, unseen categories)
- ✅ 1.7 Wasserstein (normalised) and data-quality flags
  (missing-rate change, insufficient data, constant features). Must revisit
  the 30-row minimum: no-drift PSI at 50 rows per side gives 85% false
  alarms, and JS 71% (see the 1.5 and 1.6 log entries)
  - ✅ 1.7a Normalised Wasserstein distance (reported)
  - ✅ 1.7b Per-feature evaluation with data-quality flags
  - ✅ 1.7c Sample-size-aware noise floor (approved by maintainer)
- ✅ 1.8 `/v1/profile` and `/v1/drift` endpoints with request validation +
  API tests
- ✅ 1.9 False-positive-rate tests on no-drift controls; real-data tests on
  scikit-learn bundled datasets
- ✅ 1.10 GitHub Actions workflow for `analytics` (lint, type check, tests)

## Milestone 2 — Platform backend (Spring Boot) ✅

Depends on: Milestone 1 API contracts (1.8).

- ✅ 2.1 Maven project scaffold (Java 21), Spotless, Actuator health, CI job
- ✅ 2.2 PostgreSQL + Flyway baseline migration; Testcontainers setup
- ✅ 2.3 Model registry API (`/api/v1/models`) with validation and
  Problem Details errors
- ✅ 2.4 Dataset upload, SHA-256 content-addressed file store, size limits
  (storage layer; the HTTP upload endpoints arrive with 2.6 and 2.7)
- ✅ 2.5 Analytics HTTP client with timeouts and error mapping
- ✅ 2.6 Reference registration workflow (upload → profile → persist)
- ✅ 2.7 Monitoring run lifecycle (`PENDING → RUNNING → SUCCEEDED/FAILED`)
  on a bounded executor
  - ✅ 2.7a Run table (V4), bounded executor, worker, restart recovery
  - ✅ 2.7b `POST /api/v1/models/{id}/runs`, `GET /api/v1/runs/{runId}`
- ✅ 2.8 Run results API (per-feature results, run history); end-to-end
  test with a real engine

## Milestone 3 — Prediction drift and performance ✅

- ✅ 3.1 Prediction column handling (numeric vs. class labels)
  - ✅ 3.1a Engine: column roles, prediction type by task (auto-detected
    probabilities vs. labels; approved by maintainer), `prediction_drift`
  - ✅ 3.1b Backend: pass each model's task and columns to the engine
- ✅ 3.2 Ground-truth upload and join by `record_id`, join-rate reporting
  - ✅ 3.2a Engine: record id role, label join with join report,
    `POST /v1/performance`
  - ✅ 3.2b Backend: record id column on models, label upload per run
- ✅ 3.3 Classification and regression metrics on the joined labels ([#2](https://github.com/lakshaydevoo-arch/DriftWatch/issues/2))
  - ✅ 3.3a Engine: metrics per task in `/v1/performance` (positive-class
    policy approved by maintainer)
  - ✅ 3.3b Backend: store and return metrics with each labels upload
- ✅ 3.4 Reference performance baseline and degradation rules ([#3](https://github.com/lakshaydevoo-arch/DriftWatch/issues/3))
  - ✅ 3.4a Engine: baseline in the profile, degradation in `/v1/performance`
  - ✅ 3.4b Backend: store and show baseline and degradation

## Milestone 4 — Dashboard (React + TypeScript) ✅

- ✅ 4.1 Vite + React + TS scaffold, ESLint, Prettier, Vitest, CI job ([#4](https://github.com/lakshaydevoo-arch/DriftWatch/issues/4))
- ✅ 4.2 Typed API client for backend contracts ([#5](https://github.com/lakshaydevoo-arch/DriftWatch/issues/5))
- ✅ 4.3 Models list and model detail page ([#6](https://github.com/lakshaydevoo-arch/DriftWatch/issues/6))
- ✅ 4.4 Run detail: per-feature results table, drift flags, warnings ([#7](https://github.com/lakshaydevoo-arch/DriftWatch/issues/7))
- ✅ 4.5 Distribution comparison charts (reference vs. current histograms) ([#8](https://github.com/lakshaydevoo-arch/DriftWatch/issues/8))
- ✅ 4.6 Run history / drift over time ([#9](https://github.com/lakshaydevoo-arch/DriftWatch/issues/9))
  - ✅ 4.6a Backend: per-feature history aligned with the run history
  - ✅ 4.6b Dashboard: run history page with drift and feature trends

## Milestone 5 — Packaging and delivery ⏳

- ✅ 5.1 Dockerfiles for each service (multi-stage, non-root) ([#10](https://github.com/lakshaydevoo-arch/DriftWatch/issues/10))
- ✅ 5.2 `docker-compose.yml` for local full-stack run + `.env.example` ([#11](https://github.com/lakshaydevoo-arch/DriftWatch/issues/11))
- ✅ 5.3 Seeded demo script that registers a model and runs drift ([#12](https://github.com/lakshaydevoo-arch/DriftWatch/issues/12))
  monitoring end to end
- ⏳ 5.4 Release v0.1.0 ([#13](https://github.com/lakshaydevoo-arch/DriftWatch/issues/13))
- ✅ 5.5 Public read-only live demo: deploy kit and Oracle Cloud guide
  ([#21](https://github.com/lakshaydevoo-arch/DriftWatch/issues/21)); the
  deployment itself is done by the account owner

## Later / under consideration

- API-key authentication ([#16](https://github.com/lakshaydevoo-arch/DriftWatch/issues/16))
- Scheduled monitoring runs
- Benjamini–Hochberg correction; bootstrap confidence intervals ([#19](https://github.com/lakshaydevoo-arch/DriftWatch/issues/19))
- Multivariate drift via domain classifier
- Alerting (webhook / email)
- Object storage for datasets

Items here are not commitments; each will be justified before it is built.

## Known limitations tracked as issues

- Run recovery assumes a single backend instance ([#14](https://github.com/lakshaydevoo-arch/DriftWatch/issues/14))
- Model columns cannot be changed after creation ([#15](https://github.com/lakshaydevoo-arch/DriftWatch/issues/15))
- Workflows not yet checked with actionlint/zizmor ([#17](https://github.com/lakshaydevoo-arch/DriftWatch/issues/17))
- Unreferenced files in the dataset store are never cleaned up ([#18](https://github.com/lakshaydevoo-arch/DriftWatch/issues/18))
- Categorical drift results grow with the number of unseen categories ([#20](https://github.com/lakshaydevoo-arch/DriftWatch/issues/20))

Every task and limitation has a GitHub issue; commits that finish one say
`Closes #N`.
