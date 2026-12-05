/// <reference types="vitest/config" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// In development the dashboard and the backend are different origins
// (5173 and 8080). Instead of enabling CORS on the backend, the dev server
// forwards /api to it, so the browser only ever talks to one origin — the
// same arrangement the production container uses (a reverse proxy in front
// of both). Override the target with DRIFTWATCH_BACKEND_URL.
const backend = process.env.DRIFTWATCH_BACKEND_URL ?? "http://localhost:8080";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5173,
    strictPort: true,
    proxy: {
      "/api": { target: backend, changeOrigin: true },
    },
  },
  test: {
    environment: "jsdom",
    globals: true,
    setupFiles: ["./src/test/setup.ts"],
    restoreMocks: true,
  },
});
