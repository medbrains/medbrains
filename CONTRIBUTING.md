# Contributing to MedBrains

Thank you for helping. MedBrains runs hospitals, so the code can affect patient safety. We keep a high bar, and we are glad to help you meet it.

## Ways to contribute

- **Clinical review.** Doctors, nurses, pharmacists and administrators: tell us where a workflow or rule is wrong. Open an issue and describe what really happens on the ward.
- **Code.** Fix a bug, finish a roadmap item, improve speed or accessibility.
- **Translations.** The web app's interface text is translatable.
- **Docs.** Setup guides, how-tos, screenshots. Follow the [documentation style guide](./medbrains/apps/docs/STYLE.md).
- **Triage.** Reproduce bugs and help others in Discussions.

Good first tasks are listed in the README under [Contributing](./README.md#contributing) and labelled `good first issue`.

## Before you start

1. Search the [issues](https://github.com/medbrains/medbrains/issues) and [discussions](https://github.com/medbrains/medbrains/discussions). Someone may already be on it.
2. For anything bigger than a small fix, **open an issue first** and agree on the approach. This matters most for new screens and for anything touching clinical or regulatory rules.
3. Read [`ENGINEERING.md`](./ENGINEERING.md). It holds the architecture, coding standards and module workflow.

## Sign the contributor licence agreement

Outside pull requests are merged only after the contributor has signed the [contributor licence agreement](./CLA.md). It lets the project license your work under both the AGPL-3.0-only and the commercial licence. You keep your copyright.

Read [CLA.md](./CLA.md), then in your first pull request add your GitHub username and today's date as one line to [`signatures/cla.txt`](./signatures/cla.txt). The `CLA signed` check shows the exact line if it is missing.

You sign once. Contributing for a company, hospital or university? Your organisation signs the entity agreement first; see [CLA.md](./CLA.md#how-to-sign).

**Not signed yet?** Open an issue instead. Describe the bug or the change you want; a maintainer may pick it up.

## Never commit real patient data

Use only synthetic or fully de-identified data in code, tests, seeds, screenshots and issues. No real names, phone numbers, IDs or records, and no hospital's internal documents. Pull requests containing anything that looks like patient data are closed, and the history is cleaned.

## Development setup

**You need:** macOS or Linux, Docker, Rust 1.85+ via `rustup`, Node 24 and pnpm 10.

```bash
cd medbrains
cp .env.example .env
make db              # PostgreSQL and supporting services in Docker
make dev-db-roles    # database roles for the app
make dev-backend     # server on :3000, runs migrations
pnpm install
pnpm dev:web         # web app on http://localhost:5173
```

The workspace has about 119 Rust crates. The first build is slow and uses a lot of disk. Run only one cargo build at a time, and build just the crate you changed (`cargo clippy -p <crate>`). SQL metadata is committed in `.sqlx/`, so builds work offline with `SQLX_OFFLINE=true`.

## Running the end-to-end tests

The Playwright journeys live in `medbrains/apps/web/e2e/`. They need the server and the web app running, as in the setup above, against a development database. Start the server with `TRUSTED_PROXIES=127.0.0.1/32,::1/128`, as CI does, so each worker and each API sign-in counts as its own client for the five-a-minute sign-in limit.

The suite runs four workers at once (`E2E_WORKERS`, default 4), and each worker has its own hospital. Global setup signs in as the dev seed's `admin` only to provision hospitals `E2E-W0` … `E2E-W3` through `/api/debug/e2e/tenant` (debug builds or `MEDBRAINS_ENABLE_E2E_SEED`). Each hospital gets the first hospital's masters, its own administrator, one temporary user per role and a saved browser session under `e2e/.auth/w<slot>/`. A test sees only its worker's hospital, so a test must not rely on rows another spec file created. The tests inside a file keep their order. A file whose tests are independent says so with `test.describe.configure({ mode: "parallel" })`, so they can be spread across workers and shards. Rerunning reuses the hospitals. The canonical fixture rows (`e2e/helpers/canonical-seed.ts`) have fixed ids, so they exist only in the first hospital that seeded them. The generated smoke layer, which addresses those ids, gets 404 for them in the per-worker hospitals.

```bash
cd medbrains/apps/web
pnpm exec playwright install chromium   # once
pnpm exec playwright test --project=journeys            # one layer
pnpm exec playwright test e2e/journeys/access-alerts.spec.ts  # one file
pnpm exec playwright test --ui           # watch them run
E2E_WORKERS=1 pnpm exec playwright test --project=crud   # one worker, one hospital
pnpm exec playwright test --project=mock-chromium --no-deps   # mocked API, no server
```

CI runs the same suite (`.github/workflows/e2e.yml`) on every pull request into `main`, a `release/**` or a `hotfix/**` branch, on every push to `main` and `release/**`, and nightly on `main`. A pull request runs only the projects its changed paths need: `medbrains/apps/web/e2e/path-projects.json` maps globs to projects (first match wins), `python3 medbrains/scripts/e2e_select.py --check` validates it, and a path no rule matches runs everything. A docs-only change runs nothing; a server-only change runs every project except the mocked one. Pushes and the nightly always run everything. The six shards are cut by measured duration, not test count (`medbrains/scripts/e2e_shards.py`, weights in `e2e/timings.json`). To rebalance, copy the `e2e-timings` artifact of a full run over that file and commit it. A file whose tests are independent can say `test.describe.configure({ mode: "parallel" })`, and its tests are then shared out one by one, each weighed by its own measured time. It is report-only for now: a failing journey shows in the "Playwright results" check and the PR comment, with the HTML report, traces and videos in the `playwright-report` artifact, but does not block the merge.

### The test report

Every night the Playwright, Vitest and Rust results are combined into one report at [tests.medbrains.in](https://tests.medbrains.in), grouped by app, then module, then scenario. Each PR run also attaches the same report as the `test-report` artifact.

The grouping is filled in for you: the app is `web` or `server`, the module comes from the file name (`pharmacy-dispense.spec.ts` goes under `pharmacy`), and the scenario is the `describe` block. To set any of them yourself, or to link the test to its `test-scenario` issue, add annotations to the test. A `tms` link names the scenario the test proves, and an `issue` link names a bug it guards against:

```ts
test("pharmacist cannot dispense Schedule X without a duplicate record", {
  annotation: [
    { type: "tms", description: "5123" },        // links to issue #5123
    { type: "feature", description: "pharmacy" }, // module, when the file name is wrong
  ],
}, async ({ page }) => { /* ... */ });
```

Vitest tests are grouped the same way, from the file name and the `describe` block; issue links are for the Playwright journeys.

To look at a PR's report, download its `test-report` artifact and run `pnpm exec allure open <folder>` from `medbrains/apps/web`.

## Running the benchmarks

Hot paths have [CodSpeed](https://codspeed.io) benchmarks, written with divan in `medbrains/crates/<crate>/benches/`: HL7 v2 result parsing (`medbrains-adapter-sdk`) and the AI redaction layer (`medbrains-core`). CI runs them in CPU simulation on every pull request into `main` and posts a report that compares each benchmark with `main` (`.github/workflows/codspeed.yml`).

```bash
cd medbrains
cargo install cargo-codspeed --locked
make bench-build   # build the benchmarks
make bench-run     # run them, plain timings
make bench         # measure in CPU simulation with the codspeed CLI, as CI does
```

To cover a new hot path, add a file to the crate's `benches/`, list it as a `[[bench]]` with `harness = false` in its `Cargo.toml`, and add the crate to `BENCH_CRATES` in `medbrains/Makefile` if it is not there yet.

## Code style

The full rules are in [`ENGINEERING.md`](./ENGINEERING.md). The essentials:

**Rust**
- Edition 2024. `unsafe` is forbidden.
- Strict clippy: `unwrap`, `expect`, `panic`, `todo` and `print*` are denied. Propagate errors with `?`, and use `thiserror` in library crates.
- Compile-time-checked SQL only (`sqlx::query!` and related macros). Every hospital-scoped table has `tenant_id` and row-level security.
- `cargo fmt` and `cargo clippy` must be clean.

**TypeScript / React**
- Strict TypeScript, no `any`.
- Build screens from the `@/components/ui` components and Mantine. No raw `<button>`, `<input>` or `<table>`, and no inline `<svg>` (icons come from `@tabler/icons-react`).
- Server data goes through TanStack Query; forms use React Hook Form and Zod.
- Biome formats and lints: run `pnpm lint`.

**Accessibility (required).** Follow WCAG 2.2 AA: everything works from the keyboard, focus is visible, icon-only buttons have an `aria-label`, inputs have labels, and meaning is never shown by colour alone.

**Permissions first.** A new action defines its permission in Rust (`medbrains/crates/medbrains-core/src/permissions.rs`) before any handler or screen. Then run `python3 scripts/generate_permissions_ts.py` from `medbrains/`, and never hand-edit `packages/types/src/permissions.ts`.

**Keep it clean.** Delete dead code; don't comment it out. Don't add code "for later".

## Pull requests

1. Branch from `main`: `feature/<short-name>` or `fix/<short-name>`.
2. Keep one logical change per PR, with its screen, its API and its tests together.
3. Make the checks pass: `cargo fmt --check`, `cargo clippy`, `pnpm typecheck`, `pnpm build` and `make check-all`.
4. In the description, say what changed, why, and how you checked it. Link the issue (`Closes #123`).
5. Add tests for new endpoints and screens. A test should fail if the behaviour breaks.
6. Sign the CLA by adding your line to `signatures/cla.txt`. The pull request cannot be merged before you do.

A maintainer will review. Please be kind; see the [Code of Conduct](./CODE_OF_CONDUCT.md).

## Security

Do not report vulnerabilities in public issues. Follow [SECURITY.md](./SECURITY.md).

## Licence

MedBrains is dual-licensed (AGPL-3.0-only and commercial). Pull requests are merged only after you sign the [contributor licence agreement](./CLA.md): your contribution is licensed under the AGPL-3.0-only, and you grant the maintainer the right to also license it commercially. You keep your copyright. The name and logo are covered by the [trademark policy](./TRADEMARKS.md).

## Contribute a test scenario, no code needed

Know how a hospital task should go? Open a [test scenario](https://github.com/medbrains/medbrains/issues/new?template=test_scenario.yml): who does it, the starting situation, what they do and what MedBrains must do. Each accepted scenario becomes an automated test on every app it names (web, Android, iPhone, desktop, TV, kiosk, the OS box or the API) and runs on every change. Scenarios labelled `test-scenario` are also good first issues for anyone who wants to write the test.
