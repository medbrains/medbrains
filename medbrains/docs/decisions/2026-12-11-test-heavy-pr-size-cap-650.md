---
date: 2026-12-11
title: Raise test-heavy PR size cap from 500 to 650 lines (keep production cap at 400)
status: decided
area: ci
---

## What

Raise `MAX_LINES_TESTS` in `medbrains/scripts/check_pr_size.py` from `500` to `650` lines when test files make up at least 50% of the hand-written diff, while keeping the standard production PR limit strictly at `400` lines and `10` files. Update `ENGINEERING.md` and `AGENTS.md` to match.

## Why

Safety-critical hospital fixes (live Postgres concurrency tests, Vitest + React Testing Library UI suites, Playwright WCAG checks) regularly require 250–400 lines of thorough regression tests to cover a 150–250 line production change. Capping test-heavy PRs at 500 lines forced engineers to trim test cases or split tightly coupled tests away from the fix they verify, which works against our ≥80% new-code coverage and regression-test gates. Keeping pure production diffs capped at 400 lines preserves small, reviewable logic changes while giving test-heavy PRs room for full regression coverage.

## Rejected

- Raising the general production PR limit (`MAX_LINES = 400`) to `650`: large unsplit production diffs lower code review defect detection.
- Exempting test files completely from the PR size check: unbounded test boilerplate still slows review and hides copy-pasted fixtures.
