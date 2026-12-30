#!/usr/bin/env python3
"""Strict pre-merge SonarCloud, coverage, duplication, and CI gate for MedBrains PRs.

Blocks `gh pr merge` (via `medbrains/scripts/hooks/before_bash.py` or direct CLI)
unless EVERY condition holds:
  1. SonarCloud reports zero new bugs/vulnerabilities/hotspots/smells, `<= 3%`
     new-code duplication, and `>= 80%` new-code coverage on PRs touching Web,
     Android, or iOS (fails closed when SonarCloud is pending or missing on code
     PRs; pure Rust PRs tolerate SonarCloud's nightly-only Rust LCOV rule only
     when `Coverage on New Code` is the sole failed condition).
  2. Zero failing non-Sonar CI or security checks.
  3. Gitar is currently paused/optional: when absent, merges are not blocked;
     if a Gitar check or review comment IS present with open findings, it still
     blocks until resolved.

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
SONAR_CODE_PREFIXES = (
    "medbrains/crates/", "medbrains/apps/web/src/", "medbrains/packages/",
    "medbrains/apps/ios/", "medbrains/apps/android/", "medbrains/scripts/", "website/src/",
)


def strip_tags(text: str) -> str:
    """Remove HTML tags and collapse whitespace to single spaces."""
    return re.sub(r"\s+", " ", TAG_RE.sub(" ", text)).strip()


def latest_bot_comments(comments: list[dict]) -> tuple[str, str]:
    """Select the newest Gitar Code Review and SonarCloud comments by created_at."""
    ordered = sorted(comments, key=lambda c: c.get("created_at") or "")
    gitar_body, sonar_body = "", ""
    for m in ordered:
        login = ((m.get("user") or {}).get("login") or "").lower()
        body = m.get("body") or ""
        if "gitar" in login and "Code Review" in body:
            gitar_body = body
        elif "sonar" in login:
            sonar_body = body
    return gitar_body, sonar_body


def evaluate_gitar_comment(body: str) -> list[str]:
    """Return blocking reasons if a Gitar review comment is present with open findings."""
    reasons: list[str] = []
    if not body:
        return []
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


def evaluate_sonar_comment(body: str, changed_files: list[str], sonar_check_failed: bool) -> list[str]:
    """Fail closed on missing/failed SonarCloud quality gate, duplication, or UI coverage."""
    touches_code = any(f.startswith(SONAR_CODE_PREFIXES) for f in changed_files)
    touches_ui = any(f.startswith(COVERED_UI_PREFIXES) for f in changed_files)
    if not body:
        if sonar_check_failed or touches_code:
            return ["SonarCloud quality gate result is missing (fail closed)"]
        return []
    if "Quality Gate Passed" in body:
        return []
    reasons: list[str] = []
    conds = SONAR_FAIL_RE.findall(body)
    if not conds:
        return ["SonarCloud Quality Gate failed (inspect dashboard before merging)"]
    for cond in conds:
        if "coverage on new code" in cond.lower() and not touches_ui:
            continue  # Rust llvm-cov runs nightly/main (.github/workflows/sonarqube.yml).
        reasons.append(f"SonarCloud failed condition: {cond}")
    return reasons


def evaluate_checks(checks: list[dict], _head_sha: str) -> tuple[list[str], bool]:
    """Return (blocking reasons, sonar_check_failed) from GitHub status checks."""
    reasons: list[str] = []
    sonar_failed = False
    for c in checks:
        name = c.get("name") or c.get("context") or ""
        status = (c.get("status") or c.get("state") or "").upper()
        conc = (c.get("conclusion") or "").upper()
        low = name.lower()
        if "gitar" in low:
            if status != "COMPLETED" or conc != "SUCCESS":
                reasons.append(f"Gitar check is not completed/success ({status}/{conc})")
        elif "sonar" in low:
            if status in ("QUEUED", "IN_PROGRESS", "PENDING"):
                reasons.append(f"Sonar check still running: {name} ({status})")
            elif conc in ("FAILURE", "ERROR", "TIMED_OUT", "ACTION_REQUIRED"):
                sonar_failed = True
        elif conc in ("FAILURE", "ERROR", "TIMED_OUT", "ACTION_REQUIRED"):
            reasons.append(f"Check failed: {name} ({conc})")
    return reasons, sonar_failed


def fetch_pr_data(pr_number: str, repo: str = "") -> tuple[dict, list[dict]]:
    """Fetch PR metadata, files, checks, and all paginated issue comments via gh CLI."""
    view_cmd = ["gh", "pr", "view", pr_number, "--json", "headRefOid,files,statusCheckRollup"]
    api_path = f"repos/{repo}/issues/{pr_number}/comments?per_page=100" if repo else f"repos/{{owner}}/{{repo}}/issues/{pr_number}/comments?per_page=100"
    if repo:
        view_cmd.extend(["-R", repo])
    view = json.loads(subprocess.check_output(view_cmd, text=True))
    pages = json.loads(subprocess.check_output(["gh", "api", "--paginate", "--slurp", api_path], text=True))
    comments = [item for page in pages for item in (page if isinstance(page, list) else [page])]
    return view, comments


def check_pr(pr_number: str, repo: str = "") -> list[str]:
    """Run all AI review, coverage, duplication, and check gates on pr_number."""
    view, comments = fetch_pr_data(pr_number, repo=repo)
    head_sha = view.get("headRefOid") or ""
    changed_files = [f.get("path", "") for f in view.get("files") or []]
    gitar_body, sonar_body = latest_bot_comments(comments)
    reasons, sonar_failed = evaluate_checks(view.get("statusCheckRollup") or [], head_sha)
    reasons.extend(evaluate_gitar_comment(gitar_body))
    reasons.extend(evaluate_sonar_comment(sonar_body, changed_files, sonar_failed))
    return reasons


def run_self_test() -> int:
    """Verify gate logic against passing, failing, paused-Gitar, and missing-Sonar fixtures."""
    ok_g = "<summary><b>Code Review</b> <kbd>✅ Approved</kbd> <kbd>2 closed / 2 findings</kbd></summary>"
    bad_g = "<summary><b>Code Review</b> <kbd>⚠️ Changes requested</kbd> <kbd>0 closed / 1 findings</kbd></summary><summary>⚠️ Bug: x</summary>"
    assert evaluate_gitar_comment("") == [], "missing Gitar must not block while paused"
    assert evaluate_checks([{"name": "CI/Rust tests", "status": "COMPLETED", "conclusion": "SUCCESS"}], "abc123") == ([], False)
    assert evaluate_gitar_comment(ok_g) == []
    assert evaluate_gitar_comment(bad_g)
    g, _ = latest_bot_comments([
        {"user": {"login": "gitar-bot[bot]"}, "created_at": "2026-12-11T02:00:00Z", "body": bad_g},
        {"user": {"login": "gitar-bot[bot]"}, "created_at": "2026-12-11T01:00:00Z", "body": ok_g},
    ])
    assert evaluate_gitar_comment(g), "must pick newest Gitar comment by created_at"
    assert evaluate_sonar_comment("", ["medbrains/apps/web/src/a.tsx"], False), "missing Sonar on code must block"
    assert evaluate_sonar_comment("", ["medbrains/docs/a.md"], True), "failed Sonar without comment must block"
    assert evaluate_sonar_comment("", ["medbrains/docs/a.md"], False) == []
    cov = "**Quality Gate failed** [42.9% Coverage on New Code](https://sonarcloud.io/component_measures?id=x&metric=new_coverage)"
    assert evaluate_sonar_comment(cov, ["medbrains/apps/web/src/a.tsx"], True)
    assert evaluate_sonar_comment(cov, ["medbrains/crates/medbrains-core/src/a.rs"], True) == []
    dup = "**Quality Gate failed** [18.4% Duplication on New Code](https://sonarcloud.io/component_measures?id=x&metric=new_duplicated_lines_density)"
    assert evaluate_sonar_comment(dup, ["medbrains/crates/medbrains-core/src/a.rs"], True)
    print("check-ai-review-gate: self-test OK")
    return 0


def main(argv: list[str] | None = None) -> int:
    """Parse CLI arguments and exit 0 only when all review and quality gates pass."""
    parser = argparse.ArgumentParser(description="Strict Gitar + SonarCloud + CI pre-merge gate")
    parser.add_argument("pr", nargs="?", help="PR number to validate before merging")
    parser.add_argument("-R", "--repo", default="", help="Optional owner/repo override")
    parser.add_argument("--self-test", action="store_true", help="Run built-in unit self-tests")
    args = parser.parse_args(argv)
    if args.self_test:
        return run_self_test()
    if not args.pr or not args.pr.isdigit():
        print("usage: check_ai_review_gate.py <pr-number> [-R owner/repo] | --self-test", file=sys.stderr)
        return 2
    reasons = check_pr(args.pr, repo=args.repo)
    if reasons:
        print(f"BLOCKED PR #{args.pr} — resolve every finding before merging:", file=sys.stderr)
        for r in reasons:
            print(f"  - {r}", file=sys.stderr)
        return 1
    print(f"check-ai-review-gate: PR #{args.pr} OK (Sonar/CI green, no open findings)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
