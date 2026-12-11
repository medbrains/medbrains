import { defineConfig, devices } from "@playwright/test";

const PORT = Number(process.env.WEBSITE_E2E_PORT ?? 4329);
const BASE_URL = process.env.WEBSITE_E2E_BASE_URL ?? `http://127.0.0.1:${PORT}`;

/**
 * Playwright configuration for the MedBrains public marketing website (`website/`).
 * Serves the static Astro production build (`dist/`) via `astro preview`.
 */
export default defineConfig({
  testDir: "./e2e",
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: process.env.CI ? [["github"], ["list"]] : [["list"]],
  timeout: 30_000,
  expect: { timeout: 10_000 },
  use: {
    baseURL: BASE_URL,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
  },
  projects: [
    {
      name: "website-chromium",
      use: { ...devices["Desktop Chrome"], viewport: { width: 1440, height: 900 } },
    },
  ],
  webServer: process.env.WEBSITE_E2E_BASE_URL
    ? undefined
    : {
        command: `npx astro preview --host 127.0.0.1 --port ${PORT}`,
        url: BASE_URL,
        reuseExistingServer: !process.env.CI,
        timeout: 30_000,
      },
});
