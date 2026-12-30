import { defineConfig, devices } from "@playwright/test";
import { authStatePath } from "./e2e/helpers/e2e-identities";
import { E2E_WORKERS, slotForwardedFor, workerSlot } from "./e2e/helpers/worker-tenant";

/** Journeys that start a payment provider stand-in on its fixed port (the `payments` project). */
const PROVIDER_STAND_IN_SPECS =
  /journeys\/(payments-(online|finance|guard|provider-switch)|payment-links|collect-money-bugs|customer-display)\.spec\.ts/;

export default defineConfig({
  testDir: "./e2e",
  globalTeardown: "./e2e/global-teardown.ts",
  // Files run side by side, each worker in its own hospital (e2e/helpers/worker-tenant.ts);
  // the tests inside a file keep their order, since a journey's steps build on each other.
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: E2E_WORKERS,
  // CI (e2e.yml) runs in shards; each writes a blob that playwright.merge.config.ts turns
  // into one HTML report, one JUnit file and Allure results. Locally, write Allure results
  // alongside the HTML report so `pnpm run report:allure` works after any mock or live run.
  reporter: process.env.CI
    ? [["github"], ["blob"]]
    : [
        ["html"],
        [
          "allure-playwright",
          {
            resultsDir: "allure-results/playwright",
            detail: true,
            suiteTitle: false,
          },
        ],
      ],
  timeout: 30_000,
  expect: { timeout: 10_000 },

  use: {
    baseURL: process.env.E2E_BASE_URL ?? "http://localhost:5173",
    // This file is loaded again in every worker, so the slot here is that worker's.
    extraHTTPHeaders: { "X-Forwarded-For": slotForwardedFor(workerSlot()) },
    ignoreHTTPSErrors: true,
    trace: "on-first-retry",
    screenshot: "only-on-failure",
    // A failing CI journey keeps its video beside the trace; locally that is opt-in.
    video: process.env.CI ? "retain-on-failure" : "off",
  },

  projects: [
    // A hospital and role users per worker (API only), then each worker's browser session.
    { name: "tenants", testMatch: /tenants\.setup\.ts/ },
    { name: "setup", testMatch: /global-setup\.ts/, dependencies: ["tenants"] },
    // API-only layers. They talk HTTP and never open a page, so they neither
    // need a browser binary nor the browser login the `setup` project performs.
    {
      name: "api",
      testMatch: /(smoke\/.*\.smoke\.spec|identity\/identity\.spec)\.ts/,
      dependencies: ["tenants"],
    },

    // Layer 1 — API smoke (auto-generated, REST-only, no UI auth needed)
    {
      name: "smoke",
      testMatch: /smoke\/api\/.*\.smoke\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"],
    },

    // Layer 2 — Module CRUD (REST-only)
    {
      name: "crud",
      testMatch: /crud\/.*\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        storageState: authStatePath,
      },
      dependencies: ["setup"],
    },

    // Layer 3 — Form-field validation (UI)
    {
      name: "forms",
      testMatch: /forms\/.*\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        storageState: authStatePath,
      },
      dependencies: ["setup"],
    },

    // Layer 4 — Analytics endpoints (REST-only)
    {
      name: "analytics",
      testMatch: /analytics\/.*\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        storageState: authStatePath,
      },
      dependencies: ["setup"],
    },

    // Layer 6 — RBAC matrix (REST-only, multi-role login per spec)
    {
      name: "rbac",
      testMatch: /rbac\/.*\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"],
    },

    // Layer 5 — End-to-end journeys (hybrid UI + REST)
    {
      name: "journeys",
      // e2e/journeys/ used to fall through to the default project, which the
      // deploy gate never runs; four journey specs sat outside it.
      testMatch: /(scenarios|journeys)\/.*\.spec\.ts/,
      testIgnore: PROVIDER_STAND_IN_SPECS,
      // Several roles on one dev server in parallel: screens take longer than 5s.
      expect: { timeout: 10_000 },
      use: {
        ...devices["Desktop Chrome"],
        storageState: authStatePath,
      },
      dependencies: ["setup"],
    },

    // The journeys that start the Razorpay or Cashfree stand-in (e2e/journeys/support/
    // razorpay.ts, cashfree.ts). The server has one API base per provider, so a stand-in
    // listens on one fixed port and only one worker at a time may run these files.
    {
      name: "payments",
      testMatch: PROVIDER_STAND_IN_SPECS,
      workers: 1,
      // Whole cashier journeys: two or three screens, a webhook and the outbox worker
      // each. On a CI shard they ran past the 30s default with every step passing.
      timeout: 90_000,
      expect: { timeout: 10_000 },
      use: {
        ...devices["Desktop Chrome"],
        storageState: authStatePath,
      },
      dependencies: ["setup"],
    },

    // Accessibility — UI journeys with WCAG 2 AAA machine-testable gates
    // Nothing breaks when used: every page and tab each role can reach.
    {
      name: "robustness",
      testMatch: /robustness\/.*\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"],
    },
    {
      name: "accessibility",
      testMatch: /accessibility\/.*\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        storageState: authStatePath,
      },
      dependencies: ["setup"],
    },

    // Linkages — one module's action asserted through another module's
    // effect. Longer per-test budget because pipeline effects are polled.
    {
      name: "linkages",
      testMatch: /linkages\/.*\.spec\.ts/,
      timeout: 90_000,
      use: {
        ...devices["Desktop Chrome"],
        storageState: authStatePath,
      },
      dependencies: ["setup"],
    },

    // Screens — every nav route rendered as a role that holds its gate, and
    // refused for one that does not. Logs in per role, so no storageState.
    {
      // Layer 1b — generated negatives: a write with its required fields
      // missing is refused as 400/422, a write against an absent record is
      // refused as 404. Logs in itself, like smoke.
      name: "writes",
      testMatch: /writes\/.*\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"],
    },
    {
      name: "screens",
      testMatch: /screens\/.*\.spec\.ts/,
      timeout: 60_000,
      use: { ...devices["Desktop Chrome"] },
      dependencies: ["setup"],
    },

    // Default project — every spec not in a layered directory.
    {
      name: "chromium",
      use: {
        ...devices["Desktop Chrome"],
        storageState: authStatePath,
      },
      dependencies: ["setup"],
      testIgnore:
        /(mock|smoke\/api|writes|crud|forms|analytics|rbac|scenarios|journeys|accessibility|robustness|linkages|screens|payments-live|perf)\/.*\.spec\.ts/,
    },

    {
      // Razorpay TEST mode through the real hosted checkout (opt-in): the spec
      // self-skips unless RAZORPAY_LIVE_TEST=1. The mocked payments journeys
      // live in the `journeys` project (e2e/journeys/payments-*.spec.ts).
      name: "payments-live",
      testMatch: /payments-live\/.*\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
        storageState: authStatePath,
        trace: "on",
      },
      dependencies: ["setup"],
    },

    // Startup cost and shift-long heap (e2e/perf), against a production build
    // served by `vite preview`. Run on demand: `make perf-web`.
    {
      name: "perf",
      testMatch: /perf\/.*\.perf\.spec\.ts/,
      use: { ...devices["Desktop Chrome"] },
    },
    {
      name: "perf-webkit",
      testMatch: /perf\/.*\.perf\.spec\.ts/,
      use: { ...devices["Desktop Safari"] },
    },

    {
      name: "mock-chromium",
      testMatch: /mock\/.*\.spec\.ts/,
      use: {
        ...devices["Desktop Chrome"],
      },
      // Needs no server, but a project with no dependency runs in the first phase, and every
      // project that depends on setup waits for that whole phase: the mock specs held three
      // of four workers idle. Without a server: `--project=mock-chromium --no-deps`.
      dependencies: ["setup"],
    },
  ],
});
