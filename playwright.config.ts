import { defineConfig, devices } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  // Against the live site every step crosses the internet, sometimes slowly.
  timeout: process.env.TEST_BASE_URL ? 240_000 : 90_000,
  expect: { timeout: process.env.TEST_BASE_URL ? 30_000 : 5_000 },
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: {
    baseURL: process.env.TEST_BASE_URL || "http://localhost:8788",
    channel: "chrome",
    trace: "off",
  },
  projects: [{ name: "chrome", use: { ...devices["Desktop Chrome"], channel: "chrome" } }],
});
