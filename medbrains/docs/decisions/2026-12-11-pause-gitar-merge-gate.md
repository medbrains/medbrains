---
date: 2026-12-11
title: Pause mandatory Gitar check in pre-merge review gate while keeping SonarCloud and CI gates enforced
status: decided
area: ci
---

## What
Update `medbrains/scripts/check_ai_review_gate.py` so missing Gitar check-runs or comments no longer block `gh pr merge` while Gitar is paused/removed. Keep strict fail-closed enforcement for SonarCloud (0 new bugs/vulnerabilities/hotspots/smells, <= 3% duplication, >= 80% new-code coverage on Web/Android/iOS), all CI/security checks, and the `--admin` merge ban. If a Gitar review IS present on a PR with open findings, it still blocks.

## Why
Gitar's monthly quota is paused and the owner requested removing Gitar from the merge blocker for now so green, SonarCloud-verified PRs are not stalled waiting for a check-run that never fires. Unattended auto-merge (`medbrains/scripts/auto_merge_eligible.py`) remains unchanged and fail-closed.

## Rejected
- Removing `check_ai_review_gate.py` or `before_bash.py` entirely (would weaken SonarCloud coverage/duplication enforcement and the `--admin` merge ban).
- Removing Gitar from `auto_merge_eligible.py` (would let low-risk PRs auto-merge without any reviewer).
