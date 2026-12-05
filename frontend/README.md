# frontend — monitoring dashboard

**Status:** scaffold (task 4.1). Pages arrive with tasks 4.3–4.6.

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

In the Docker Compose setup (Milestone 5) the same rule holds: a reverse proxy
serves the built files and forwards `/api` to the backend on one origin. See
[ARCHITECTURE.md](../ARCHITECTURE.md#10-key-decisions), decision D9.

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
├── eslint.config.js
├── tsconfig*.json        app code (src/) and tool config files
└── src/
    ├── main.tsx          mounts <App/>
    ├── App.tsx           application shell
    ├── index.css
    └── test/setup.ts     jest-dom matchers, cleanup after each test
```

Planned: `src/api/` (typed client, 4.2), `src/pages/` and `src/components/`
(4.3–4.6).

## Dependencies

| Package                                                                           | Purpose                                                                    |
| --------------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| react, react-dom                                                                  | UI                                                                         |
| typescript (6.0)                                                                  | Static typing. 7.0 is not used yet: `typescript-eslint` supports up to 6.0 |
| vite, @vitejs/plugin-react                                                        | Dev server and build                                                       |
| vitest, jsdom, @testing-library/*                                                 | Unit and component tests                                                   |
| eslint, typescript-eslint, eslint-plugin-react-hooks, eslint-plugin-react-refresh | Linting                                                                    |
| prettier                                                                          | Formatting                                                                 |

Routing (react-router) is added with the first pages (4.3); a charting library
is chosen in 4.5.
