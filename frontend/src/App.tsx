/**
 * Application shell and routes. The router itself is supplied by the caller
 * (`BrowserRouter` in `main.tsx`, `MemoryRouter` in tests), and so is the API
 * client (`ApiProvider`).
 */

import { Link, Route, Routes } from "react-router";
import { Empty } from "./components/status.tsx";
import { ModelDetailPage } from "./pages/ModelDetailPage.tsx";
import { ModelsPage } from "./pages/ModelsPage.tsx";
import { RunHistoryPage } from "./pages/RunHistoryPage.tsx";
import { RunPage } from "./pages/RunPage.tsx";

export function App() {
  return (
    <div className="app">
      <header className="app-header">
        <Link to="/" className="app-title">
          DriftWatch
        </Link>
        <span className="app-subtitle">ML monitoring</span>
      </header>
      <main className="app-main">
        <Routes>
          <Route path="/" element={<ModelsPage />} />
          <Route path="/models/:modelId" element={<ModelDetailPage />} />
          <Route path="/models/:modelId/runs" element={<RunHistoryPage />} />
          <Route path="/runs/:runId" element={<RunPage />} />
          <Route path="*" element={<NotFound />} />
        </Routes>
      </main>
    </div>
  );
}

function NotFound() {
  return (
    <Empty title="This page does not exist.">
      <p>
        <Link to="/">Go to the models list</Link>
      </p>
    </Empty>
  );
}
