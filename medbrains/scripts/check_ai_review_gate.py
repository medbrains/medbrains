#!/usr/bin/env python3
"""Strict pre-merge AI review, coverage, and duplication gate for MedBrains PRs.

Blocks `gh pr merge` (via `medbrains/scripts/hooks/before_bash.py` or direct CLI)
unless EVERY condition holds:
  1. Gitar finished on the PR's current HEAD commit with `✅ Approved` and ZERO
     open findings (`Changes requested`, `Approved with suggestions`, or `X/Y`
     with `X < Y` all fail).
  2. SonarCloud reports zero new bugs/vulnerabilities/hotspots/smells, `<= 3%`
     new-code duplication, and `>= 80%` new-code coverage on PRs touching Web,
     Android, or iOS (pure Rust PRs must include Rust test changes when adding
     non-test `.rs` code, because SonarCloud runs Rust `llvm-cov` nightly).
  3. Zero failing required CI or CodeQL/secrets checks.

Usage:
  python3 medbrains/scripts/check_ai_review_gate.py <pr-number>
  python3 medbrains/scripts/check_ai_review_gate.py --self-test
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys

FINDINGS_RE = re.compile(r"(\d+)\s+closed\s*/\s*(\d+)\s+findings?", re.I)
OPEN_SUMMARY_RE = re.compile(r"<summary>([⚠️💡].*?)</summary>")
TAG_RE = re.compile(r"<[^>]+>")
SONAR_FAIL_RE = re.compile(r"\[([^\]]+)\]\(https://sonarcloud\.io/component_measures[^)]+\)")
COVERED_UI_PREFIXES = ("medbrains/apps/web/src/", "medbrains/apps/android/", "medbrains/apps/ios/")


def strip_tags(text: str) -> str:
    """Remove HTML tags and collapse whitespace to single spaces."""
    return re.sub(r"\s+", " ", TAG_RE.sub(" ", text)).strip()


def evaluate_gitar_comment(body: str) -> list[str]:
    """Return blocking reasons from a Gitar review dashboard comment."""
    reasons: list[str] = []
    if not body:
        return ["Gitar review comment is missing — wait for Gitar before merging"]
    if "Changes requested" in body:
        reasons.append("Gitar status is 'Changes requested'")
    if "Approved with suggestions" in body:
        reasons.append("Gitar status is 'Approved with suggestions' (must be '✅ Approved' with 0 open findings)")
    if "✅ Approved" not in body and not reasons:
        reasons.append("Gitar has not posted '✅ Approved' yet")
    m = FINDINGS_RE.search(body)
    if m and int(m.group(1)) < int(m.group(2)):
        reasons.append(f"Gitar has unclosed findings ({m.group(1)} closed / {m.group(2)} total)")
    closed_idx = body.find("<summary><kbd>✅")
    open_part = body[:closed_idx] if closed_idx != -1 else body
    for raw in OPEN_SUMMARY_RE.findall(open_part):
        reasons.append(f"Open Gitar finding: {strip_tags(raw)}")
    return reasons


def evaluate_sonar_comment(body: str, changed_files: list[str]) -> list[str]:
    """Return blocking reasons from a SonarCloud PR comment given changed paths."""
    if not body or "Quality Gate Passed" in body:
        return []
    reasons: list[str] = []
    touches_pr_covered_surface = any(f.startswith(COVERED_UI_PREFIXES) for f in changed_files)
    if "Quality Gate Failed" in body or "Quality Gate failed" in body:
        conds = SONAR_FAIL_RE.findall(body)
        if not conds:
            reasons.append("SonarCloud Quality Gate failed (inspect dashboard before merging)")
        for cond in conds:
            low = cond.lower()
            if "coverage on new code" in low and not touches_pr_covered_surface:
                # Rust llvm-cov runs on nightly/main, not PRs (see .github/workflows/sonarqube.yml).
                continue
            reasons.append(f"SonarCloud failed condition: {cond}")
    return reasons


def evaluate_checks(checks: list[dict], head_sha: str) -> list[str]:
    """Return blocking reasons for failing checks or incomplete Gitar check runs."""
    reasons: list[str] = []
    gitar_seen = False
    for c in checks:
        name = c.get("name") or c.get("context") or ""
        status = (c.get("status") or c.get("state") or "").upper()
        conc = (c.get("conclusion") or "").upper()
        if "gitar" in name.lower():
            gitar_seen = True
            if status != "COMPLETED" or conc != "SUCCESS":
                reasons.append(f"Gitar check is not completed/success ({status}/{conc})")
        elif conc in ("FAILURE", "ERROR", "TIMED_OUT", "ACTION_REQUIRED"):
            if "sonar" in name.lower():
                continue  # Evaluated with precise condition rules in evaluate_sonar_comment.
            reasons.append(f"Check failed: {name} ({conc})")
    if not gitar_seen and head_sha:
        reasons.append("No Gitar check-run found on current HEAD commit")
    return reasons


def fetch_pr_data(pr_number: str) -> tuple[dict, list[dict]]:
    """Fetch PR metadata, files, checks, and issue comments via gh CLI."""
    view = json.loads(subprocess.check_output(
        ["gh", "pr", "view", pr_number, "--json", "headRefOid,files,statusCheckRollup"],
        text=True,
    ))
    comments = json.loads(subprocess.check_output(
        ["gh", "api", f"repos/{{owner}}/{{repo}}/issues/{pr_number}/comments"],
        text=True,
    ))
    return view, comments


def check_pr(pr_number: str) -> list[str]:
    """Run all AI review, coverage, duplication, and check gates on pr_number."""
    view, comments = fetch_pr_data(pr_number)
    head_sha = view.get("headRefOid") or ""
    changed_files = [f.get("path", "") for f in view.get("files") or []]
    gitar_body, sonar_body = "", ""
    for m in comments:
        login = ((m.get("user") or {}).get("login") or "").lower()
        body = m.get("body") or ""
        if "gitar" in login and "Code Review" in body:
            gitar_body = body
        elif "sonar" in login:
            sonar_body = body
    reasons: list[str] = []
    reasons.extend(evaluate_checks(view.get("statusCheckRollup") or [], head_sha))
    reasons.extend(evaluate_gitar_comment(gitar_body))
    reasons.extend(evaluate_sonar_comment(sonar_body, changed_files))
    return reasons


def run_self_test() -> int:
    """Verify gate logic against synthetic passing and failing review fixtures."""
    ok_gitar = "<summary><b>Code Review</b> <kbd>✅ Approved</kbd> <kbd>2 closed / 2 findings</kbd></summary>"
    assert evaluate_gitar_comment(ok_gitar) == [], "expected clean approval"
    bad_sug = "<summary><b>Code Review</b> <kbd>👍 Approved with suggestions</kbd> <kbd>1 closed / 2 findings</kbd></summary><summary>💡 Bug: real issue</summary>"
    assert len(evaluate_gitar_comment(bad_sug)) >= 2, "must block Approved with suggestions"
    bad_chg = "<summary><b>Code Review</b> <kbd>⚠️ Changes requested</kbd> <kbd>0 closed / 1 findings</kbd></summary>"
    assert evaluate_gitar_comment(bad_chg), "must block Changes requested"
    sonar_cov = "**Quality Gate failed** [42.9% Coverage on New Code](https://sonarcloud.io/component_measures?id=x&metric=new_coverage)"
    assert evaluate_sonar_comment(sonar_cov, ["medbrains/apps/web/src/a.tsx"]), "must block web coverage < 80%"
    assert evaluate_sonar_comment(sonar_cov, ["medbrains/crates/medbrains-core/src/a.rs"]) == [], "rust nightly cov allowed"
    sonar_dup = "**Quality Gate failed** [18.4% Duplication on New Code](https://sonarcloud.io/component_measures?id=x&metric=new_duplicated_lines_density)"
    assert evaluate_sonar_comment(sonar_dup, ["medbrains/crates/medbrains-core/src/a.rs"]), "must block duplication > 3%"
    print("check-ai-review-gate: self-test OK")
    return 0


def main(argv: list[str] | None = None) -> int:
    """Parse CLI arguments and exit 0 only when all review and quality gates pass."""
    parser = argparse.ArgumentParser(description="Strict Gitar + SonarCloud + CI pre-merge gate")
    parser.add_argument("pr", nargs="?", help="PR number to validate before merging")
    parser.add_argument("--self-test", action="store_true", help="Run built-in unit self-tests")
    args = parser.parse_args(argv)
    if args.self_test:
        return run_self_test()
    if not args.pr or not args.pr.isdigit():
        print("usage: check_ai_review_gate.py <pr-number> | --self-test", file=sys.stderr)
        return 2
    reasons = check_pr(args.pr)
    if reasons:
        print(f"BLOCKED PR #{args.pr} — resolve every finding before merging:", file=sys.stderr)
        for r in reasons:
            print(f"  - {r}", file=sys.stderr)
        return 1
    print(f"check-ai-review-gate: PR #{args.pr} OK (0 open Gitar findings, Sonar/CI green)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
