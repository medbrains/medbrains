# How we approach a problem

Before we write code or change a process, we test every option against four questions: **Does it make MedBrains better, cheaper, safer, and easier?**

A good change improves at least one axis without quietly hurting the others. If an option hurts safety, we reject it or redesign it. If it trades off one of the other three, we write the trade-off down in `docs/decisions/`.

## 1. Better — Does it solve the real hospital problem?

Start from the ward, desk, or pharmacy counter, not from a table or an API route. Understand who is blocked, what fails today, and what "fixed" looks like on screen for that role.

- **Example:** When a pharmacy store issues stock (`crates/medbrains-db/src/stock.rs`), it checks the hospital's minimum shelf-life setting. Reporting "short-dated stock" only makes sense when lowering that setting would actually fill the order; otherwise we report the real shortfall so a storekeeper is not sent to change a setting that cannot help.
- **Example:** Sharing offline authorization and CRDT sync in one Rust core (`crates/medbrains-edge-rn`) over UniFFI gives iOS and Android the same behaviour instead of two diverging implementations.

## 2. Cheaper — Does it cut hardware, cloud, CI, or maintenance cost?

Spend money, compute, and engineering time where they change patient care or reliability. Remove whole classes of operational cost before micro-optimising.

- **Example:** Removing YottaDB and storing sequences, bed state, and settings in PostgreSQL 17 eliminated a second database engine to run, back up, monitor, and patch in every hospital.
- **Example:** Running full instrumented Rust coverage nightly rather than on every pull request keeps PR checks fast, while separate Codecov language flags (`rust`, `web`, `android`) with carryforward prevent skewed PR comparisons.

## 3. Safer — Does it fail closed and hold up under faults?

Safety is a floor, not a nice-to-have. Assume power fails, networks drop, processes crash mid-request, and callers make mistakes.

- **Example:** Authorization has three outcomes — `allow`, `deny`, and `unknown` — and fails closed (`RFC-AUTHZ-2026-001`). A permission check error never becomes `allow` and never silently renders an empty ward list.
- **Example:** MedBrains OS updates write to the inactive A/B slot, verify Ed25519 signatures and hashes before touching the boot loader, and roll back automatically if health checks fail. Quiet-window restarts wait for a trusted clock, no remote users, and clear clinical guards (`crates/medbrains-os-update/src/boot.rs`).
- **Example:** Standing security sweeps run every 4 hours (`.github/workflows/security.yml`) so new advisories against unchanged dependencies are caught quickly, not a week later.

## 4. Easier — Is it simpler for hospital staff and the next engineer?

Choose plain, standard tools and one clear path over clever abstractions. Every extra toggle, drawer, or special case is a tax paid on every future change.

- **Example:** One web component seam (`@/components/ui`) and one overlay pattern (`Modal`) keep every hospital screen predictable for clinicians and eliminate layout debates in code review.
- **Example:** Local dev tooling (`scripts/dev/two_hospitals.sh`) checks preconditions up front and exits immediately with the exact fix when a server crashes, instead of waiting ten minutes to report a timeout.

## Before you code: the five-step check

1. **Name the real problem** — who hits it, in what workflow, and what breaks today.
2. **Read what already exists** — check existing code, `OS-PRINCIPLES.md`, and clinical or legal rules first.
3. **Weigh Better, Cheaper, Safer, Easier** — call out any trade-off plainly; never hide a safety regression.
4. **Pick the smallest design that works** — keep changes small, bounded, and documented; record lasting decisions in `docs/decisions/`.
5. **Prove it** — add a regression test that fails on the old code and verify the result end-to-end.
