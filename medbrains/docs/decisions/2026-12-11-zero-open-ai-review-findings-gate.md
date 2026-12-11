---
date: 2026-12-11
title: Block gh pr merge automatically when Gitar has open findings or SonarCloud fails quality, duplication, or coverage
status: decided
area: ci
---

## What

- Adds `medbrains/scripts/check_ai_review_gate.py` (`--self-test` + `<pr-number>`) to verify before any merge that:
  1. Gitar finished on the current HEAD commit with `✅ Approved` and zero open findings (`Changes requested`, `Approved with suggestions`, and `X closed / Y findings` with `X < Y` all fail).
  2. SonarCloud reports zero new bugs/vulnerabilities/hotspots/smells, `<= 3%` new-code duplication, and `>= 80%` new-code coverage on PRs touching Web, Android, or iOS (Rust coverage runs nightly via `cargo llvm-cov`).
  3. Zero non-Sonar required/security CI checks failed.
- Extends the Claude/agent PreToolUse hook (`medbrains/scripts/hooks/before_bash.py`) to intercept `gh ... pr merge` (numbers, URLs, branches, `-R/--repo`) and REST `gh api .../pulls/<n>/merge`, forbid `--admin`, and run `check_ai_review_gate.py` automatically (exit 2 hard block on any failure).
- Fixes `medbrains/scripts/hooks/after_edit.py` so `.swift`, `.kt`/`.kts`, and `docs/decisions/*.md` edits actually execute their configured checks.
- Codifies the zero-open-findings and all-surface coverage/duplication gate in `ENGINEERING.md`.

## Why

An audit of the 25 PRs merged between 2026-12-09 and 2026-12-11 found 13 PRs merged with unclosed Gitar findings (5 with `Changes requested` and 8 with `Approved with suggestions`) plus multiple Web coverage (<80%) and duplication (>3%) failures in SonarCloud. Relying on prose reminders alone failed under high-throughput AI PR waves; turning the rule into a PreToolUse hook stops tech debt at the merge command itself.

## Rejected

- **Keeping the rule as prose only in `AGENTS.md`:** Already proven insufficient under parallel PR waves.
- **Blocking Rust PRs on SonarCloud's `0.0% Coverage on New Code`:** `.github/workflows/sonarqube.yml` intentionally runs workspace `cargo llvm-cov` on nightly/main rather than PRs, so blocking Rust-only PRs on that metric would stall every Rust PR until per-crate PR coverage is wired separately.
