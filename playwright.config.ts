import { defineConfig, devices } from "@playwright/test";

const PORT = 3100;

/**
 * End-to-end tests in a real browser.
 *
 * Playwright starts its own dev server on port 3100 with a separate,
 * freshly seeded database (data/e2e.db), so your own data/ledgerly.db is
 * never touched. Tests run one at a time because they share that database;
 * files run in name order, and the destructive one (zz-data) runs last.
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
  projects: [{ name: "chromium", use: { ...devices["Desktop Chrome"] } }],
  webServer: {
    command: `npm run db:seed && npx next dev --port ${PORT}`,
    url: `http://localhost:${PORT}/accounts`,
    timeout: 180_000,
    reuseExistingServer: false,
    env: { ...(process.env as Record<string, string>), LEDGERLY_DB_PATH: "data/e2e.db" },
  },
});
