import { defineConfig } from "@playwright/test";

/**
 * E2E runs against an already running stack (docker compose up, or `npm run dev:demo`).
 * E2E_BASE_URL defaults to the Docker URL.
 */
export default defineConfig({
  testDir: "tests/e2e",
  timeout: 90_000,
  expect: { timeout: 15_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:3000",
    viewport: { width: 390, height: 844 },
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
});
