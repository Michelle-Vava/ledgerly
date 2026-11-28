import { randomBytes } from "node:crypto";
import { defineConfig, devices } from "@playwright/test";
import { ALEX_STATE } from "./tests/e2e/constants";

const PORT = 3100;

/*
 * A fresh random password for the fictional demo users on every run, so no
 * password ever lives in the repository. Set before workers start, which
 * inherit it.
 */
process.env.E2E_PASSWORD ??= randomBytes(12).toString("base64url");

/**
 * End-to-end tests in a real browser.
 *
 * Playwright starts its own dev server on port 3100 with its own data folder
 * (data/e2e: users, households and ledgers), seeded fresh, so your own data
 * is never touched. The "setup" project signs in as Alex (an owner) once and
 * saves the session; the other tests reuse it. Tests run one at a time
 * because they share that data; files run in name order, and the
 * destructive one (zz-data) runs last.
 *
 * Stop any other `npm run dev` first: two Next.js dev servers can't share
 * the same .next folder.
 */
export default defineConfig({
  testDir: "tests/e2e",
  fullyParallel: false,
  workers: 1,
  // The first visit to each page compiles it, which can take a few seconds.
  timeout: 60_000,
  expect: { timeout: 15_000 },
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never" }]],
  use: {
    baseURL: `http://localhost:${PORT}`,
    trace: "retain-on-failure",
    screenshot: "only-on-failure",
  },
  projects: [
    { name: "setup", testMatch: /auth\.setup\.ts/ },
    {
      name: "chromium",
      use: { ...devices["Desktop Chrome"], storageState: ALEX_STATE },
      dependencies: ["setup"],
    },
  ],
  webServer: {
    command: `npm run db:seed && npx next dev --port ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: {
      ...(process.env as Record<string, string>),
      LEDGERLY_DATA_DIR: "data/e2e",
      LEDGERLY_DEMO_PASSWORD: process.env.E2E_PASSWORD,
    },
  },
});
