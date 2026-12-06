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

Open <http://localhost:8080>. The API is under the same address
(`http://localhost:8080/api/v1/...`); the backend README documents it. The
first build takes a few minutes.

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
project, volumes and password), checks that it works and that data survives
a restart, and removes it; CI runs it on every change to the services.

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
