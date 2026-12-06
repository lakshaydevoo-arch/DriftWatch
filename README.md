# DriftWatch

[![analytics](https://github.com/lakshaydevoo-arch/DriftWatch/actions/workflows/analytics.yml/badge.svg)](https://github.com/lakshaydevoo-arch/DriftWatch/actions/workflows/analytics.yml)
[![backend](https://github.com/lakshaydevoo-arch/DriftWatch/actions/workflows/backend.yml/badge.svg)](https://github.com/lakshaydevoo-arch/DriftWatch/actions/workflows/backend.yml)
[![engine-contract](https://github.com/lakshaydevoo-arch/DriftWatch/actions/workflows/engine-contract.yml/badge.svg)](https://github.com/lakshaydevoo-arch/DriftWatch/actions/workflows/engine-contract.yml)
[![frontend](https://github.com/lakshaydevoo-arch/DriftWatch/actions/workflows/frontend.yml/badge.svg)](https://github.com/lakshaydevoo-arch/DriftWatch/actions/workflows/frontend.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

**DriftWatch** is an open-source ML model monitoring platform. It compares
production data against a model's reference data to detect **data drift**,
**prediction drift** and **performance degradation**, using documented,
reproducible statistical methods.

> **Project status: early development (v0.1 not released yet).** The
> statistical engine (Milestone 1), the backend API (Milestone 2) and
> prediction drift and performance monitoring (Milestone 3) and the dashboard
> (Milestone 4) are complete; packaging (Milestone 5) is next. Progress: [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md)
> and the [issues](https://github.com/lakshaydevoo-arch/DriftWatch/issues).

## What it does today

- Register a model (task type, target, prediction and record id columns) and
  its reference dataset (CSV); the schema is inferred and shown back.
- Upload production batches; each becomes an asynchronous **monitoring run**
  with per-feature drift results:
  - numeric: Population Stability Index (drift flag), Kolmogorov–Smirnov and
    normalised Wasserstein (reported)
  - categorical: Jensen–Shannon distance (drift flag), chi-square (reported)
  - a sample-size-aware noise floor that keeps false alarms on small batches
    at about 1–2%
- Report **prediction drift** separately from input drift.
- Flag data-quality problems: schema violations, missing-value changes,
  unseen categories, constant features.
- Upload ground-truth labels later and join them to a run by record id, with
  the join rate reported; compute accuracy, precision, recall, F1, ROC AUC,
  MAE, RMSE or R² on the joined rows and flag **performance degradation**
  against the model's baseline on its reference data.
- Keep every run with its configuration, engine version and dataset hashes.

- Browse it all in a **web dashboard**: models and their reference schema,
  runs with per-feature results and reference vs. current distributions, and
  drift over time per model and per feature. Uploads, and labels and
  performance results, are API-only for now.

- Run the whole stack with **one Docker Compose command** (below).

## Architecture at a glance

| Component | Tech | Role |
|-----------|------|------|
| [`backend/`](backend/) | Java 21, Spring Boot, PostgreSQL | REST API, registry, run orchestration, persistence |
| [`analytics/`](analytics/) | Python, FastAPI, Pandas, NumPy, SciPy, scikit-learn | Stateless statistical engine |
| [`frontend/`](frontend/) | React, TypeScript | Monitoring dashboard |

Details: [ARCHITECTURE.md](ARCHITECTURE.md). Statistical methods, assumptions
and limitations: [ML_MONITORING_DESIGN.md](ML_MONITORING_DESIGN.md).

## Quick start

Needs Docker with Compose v2. From the repository root:

```bash
cp .env.example .env
```

Set `POSTGRES_PASSWORD` in `.env` to a long random value (for example the
output of `openssl rand -hex 24`), then:

```bash
docker compose up --build --wait
```

Then load the demo data, two models with twelve and eight weeks of
production batches that drift in known ways, and their labels:

```bash
docker compose exec analytics python -m driftwatch_analytics.demo
```

Open <http://localhost:8080>. The API is under the same address
(`http://localhost:8080/api/v1/...`); the backend README documents it. The
first build takes a few minutes; the demo about fifteen seconds.

What the demo shows (every number is computed from the data, nothing is
hardcoded; the [analytics README](analytics/README.md#demo-data-driftwatch_analyticsdemo)
lists what each week contains):

- `credit-risk`: four stable weeks, then younger applicants with lower credit
  scores, drifting gradually; week 7's export lost the prediction column, so
  the run fails and shows as a gap; from week 9 more self-employed
  applicants, who now default more often than the model predicts, and
  accuracy degrades; week 11 has missing incomes; the last two weeks have no
  labels yet.
- `delivery-time` (regression): four stable weeks, then a new airport zone
  (a category the reference never saw) and slower deliveries, so prediction
  drift and a rising error.

Week 1 of `credit-risk` is flagged for degraded recall although nothing
changed: it is sampling noise, because degradation uses a fixed relative
tolerance without confidence intervals
([#19](https://github.com/lakshaydevoo-arch/DriftWatch/issues/19)).

| Command | Effect |
|---------|--------|
| `docker compose ps` | Services and their health |
| `docker compose logs -f backend` | Follow one service's logs |
| `docker compose down` | Stop the stack; data is kept |
| `docker compose down --volumes` | Stop it and **delete** the database and uploaded files |

What runs: PostgreSQL, the analytics engine, the backend and the dashboard,
each in its own container. Only the dashboard publishes a port, on
`127.0.0.1` by default; it forwards `/api/` to the backend, and nothing else
is reachable from the host. The database and the uploaded datasets live in
the named volumes `db-data` and `datasets`. Every setting is in
[`.env.example`](.env.example).

DriftWatch has no authentication yet
([#16](https://github.com/lakshaydevoo-arch/DriftWatch/issues/16)): keep it on
`127.0.0.1` or a trusted network.

`scripts/docker-smoke-test.sh` starts a separate copy of the stack (its own
project, volumes and password), checks that it works, that data survives a
restart and that the demo loads, and removes it; CI runs it on every change
to the services.

### Public demo

[`deploy/demo/`](deploy/demo/README.md) runs the stack on a server as a
public, read-only demo over HTTPS (Caddy in front, letting only reads
through), with a step-by-step guide for an Oracle Cloud Always Free
instance.

## Development

Each module's README has setup, run and test instructions, and describes its
container image: [analytics/README.md](analytics/README.md) (engine),
[backend/README.md](backend/README.md) (API),
[frontend/README.md](frontend/README.md) (dashboard).

## Prerequisites

- Java 21 (JDK); Maven is downloaded by the backend's wrapper (`./mvnw`)
- Python 3.12+
- Node.js 22.22+ or 24.15+ and npm
- PostgreSQL 16 (or Docker)
- Docker with Compose v2 (for the quick start and the backend's integration
  tests)

The quick start needs only Docker.


## Documentation

| Document | Purpose |
|----------|---------|
| [ARCHITECTURE.md](ARCHITECTURE.md) | Components, data flow, data model, key decisions |
| [ML_MONITORING_DESIGN.md](ML_MONITORING_DESIGN.md) | Drift and performance methods, assumptions, limitations |
| [DEVELOPMENT_ROADMAP.md](DEVELOPMENT_ROADMAP.md) | Completed, in-progress and pending work |
| [DEVELOPMENT_LOG.md](DEVELOPMENT_LOG.md) | Per-session record of what changed and how it was tested |
| [CHANGELOG.md](CHANGELOG.md) | User-facing changes per release |
| [CONTRIBUTING.md](CONTRIBUTING.md) | Workflow, commit conventions, quality checks |

## Contributing and security

Contributions follow [CONTRIBUTING.md](CONTRIBUTING.md); planned work is
tracked in [issues](https://github.com/lakshaydevoo-arch/DriftWatch/issues).
Report vulnerabilities privately as described in [SECURITY.md](SECURITY.md).

## License

[MIT](LICENSE) © 2026 Lakshya Sharma
