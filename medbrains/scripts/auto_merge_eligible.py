#!/usr/bin/env python3
"""Decides whether a pull request may merge without the owner's review (owner rule, 2026-11-30).

A pull request auto-merges only when all four agree:
  1. Gitar's latest review says "Approved" and "Low risk", and was written after the head commit
     was pushed (an approval of an older head says nothing about the new code).
  2. Its body has exactly one "Risk class:" line, and it says low.
  3. It touches no sensitive path (clinical, money, access, patient data, OS update, signing,
     migrations, CI, hooks, or these rules themselves). A fixed rule, so a confident but wrong
     AI review cannot let such a change through.
     A renamed file counts under both its old and its new path.
  4. At least one check run exists, every one finished green (success, neutral or skipped), and
     GitHub can merge it.
Anything else waits for the owner. Reads the pull request through `gh api`; prints the reasons and
exits 0 when eligible, 1 when not. When eligible the last line is the head SHA that was checked,
so the caller can merge exactly that commit (`gh pr merge --match-head-commit`).
`--self-test` checks the rules without the network.
"""

import json
import re
import subprocess
import sys

REPO = "repos/medbrains/medbrains"
GREEN = {"success", "neutral", "skipped"}

# Any changed path matching one of these needs the owner. Kept broad on purpose: a false "needs
# review" costs a click; a false "safe" could ship a wrong dose or rounding rule.
SENSITIVE = re.compile(
    r"(dose|cds|clinical|vital|news2|egfr|renal|allerg|lab|pharmac|prescri|medicat|"
    r"billing|invoice|money|gst|payment|refund|ledger|"
    r"auth|access|permission|role|consent|patient|abdm|nhcx|fhir|hl7|astm|"
    r"/os/|medbrains-os|update|rollback|boot|tpm|disk|sign|key|secret|crypto|kernel|"
    r"migrations/|\.sqlx/|"
    r"^\.github/|\.githooks/|scripts/check_|scripts/auto_merge|\.circleci/|codecov\.yml)",
    re.IGNORECASE,
)


def gh(path: str):
    """GET a GitHub REST path through gh (paginated); returns parsed JSON or raises."""
    out = subprocess.run(["gh", "api", "--paginate", path], capture_output=True, text=True, check=True)
    text = out.stdout.strip()
    return json.loads(text.replace("]\n[", ",").replace("][", ",")) if text else []


def gitar_verdict(comments: list, pushed_at: str) -> tuple[str, str]:
    """The (verdict, risk) labels of Gitar's latest review comment written at or after
    `pushed_at` (ISO-8601 UTC, when the head commit reached GitHub), or ("", "") if none."""
    bodies = [
        c["body"]
        for c in comments
        if c.get("user", {}).get("login") == "gitar-bot[bot]" and c.get("updated_at", "") >= pushed_at
    ]
    if not bodies:
        return "", ""
    labels = re.findall(r"<kbd>([^<]+)</kbd>", bodies[-1].split("Code Review", 1)[-1])
    verdict = labels[0] if labels else ""  # first label after "Code Review": Approved, Blocked, ...
    risk = next((x for x in labels if "risk" in x.lower()), "")
    return verdict, risk


def reasons(pr: dict, files: list[str], comments: list, checks: list, pushed_at: str) -> list[str]:
    """Every reason this pull request must wait for the owner; empty when it may auto-merge.
    `pushed_at` is when the head commit reached GitHub; an older Gitar review does not count."""
    why = []
    if pr.get("draft"):
        why.append("draft")
    if pr.get("mergeable_state") not in {"clean", "has_hooks"}:
        why.append(f"GitHub cannot merge it cleanly ({pr.get('mergeable_state')})")
    classes = re.findall(r"^Risk class:\s*(.*?)\s*$", pr.get("body") or "", re.IGNORECASE | re.MULTILINE)
    if [c.lower() for c in classes] != ["low"]:
        why.append('body does not say exactly "Risk class: low" (once)')
    verdict, risk = gitar_verdict(comments, pushed_at)
    if "Approved" not in verdict or "suggestions" in verdict.lower():
        why.append(f"Gitar has not plainly approved the head commit ({verdict or 'no review since the last push'})")
    if "low" not in risk.lower():
        why.append(f"Gitar does not rate it low risk ({risk or 'no rating'})")
    touched = [f for f in files if SENSITIVE.search(f)]
    if touched:
        why.append(f"touches {len(touched)} sensitive path(s), first {touched[0]}")
    if not checks:
        why.append("no check runs reported yet")
    pending = [c["name"] for c in checks if c.get("status") != "completed"]
    failed = [c["name"] for c in checks if c.get("status") == "completed" and c.get("conclusion") not in GREEN]
    if pending:
        why.append(f"{len(pending)} check(s) still running")
    if failed:
        why.append(f"{len(failed)} check(s) not green, first {failed[0]}")
    return why


def main() -> int:
    """Reads PR argv[1] from GitHub and prints the decision; exit 0 = may auto-merge."""
    if sys.argv[1:] == ["--self-test"]:
        return self_test()
    n = sys.argv[1]
    pr = gh(f"{REPO}/pulls/{n}")
    sha = pr["head"]["sha"]
    entries = gh(f"{REPO}/pulls/{n}/files?per_page=100")
    files = changed_paths(entries)
    comments = gh(f"{REPO}/issues/{n}/comments?per_page=100")
    checks = paged(gh(f"{REPO}/commits/{sha}/check-runs?per_page=100"), "check_runs")
    # Check suites are created by GitHub when the commit is pushed, so the earliest one is the
    # push time; unlike the commit date, the author cannot set it.
    suites = paged(gh(f"{REPO}/commits/{sha}/check-suites?per_page=100"), "check_suites")
    pushed_at = min((s["created_at"] for s in suites), default="9999")
    why = reasons(pr, files, comments, checks, pushed_at)
    if len(entries) != pr.get("changed_files"):
        why.append(f"saw {len(entries)} of {pr.get('changed_files')} changed files (GitHub lists at most 3,000)")
    print(f"#{n}: " + ("may auto-merge" if not why else "needs the owner: " + "; ".join(why)))
    if not why:
        print(sha)
    return 0 if not why else 1


def changed_paths(entries: list) -> list[str]:
    """Every path a pull request's file entries touch: a rename counts under its old path too,
    so moving a sensitive file somewhere harmless-looking still needs the owner."""
    return [p for f in entries for p in (f["filename"], f.get("previous_filename")) if p]


def paged(data, key: str) -> list:
    """The `key` list of a GitHub list response, joined across the pages `gh --paginate` gave."""
    return data[key] if isinstance(data, dict) else [r for p in data for r in p[key]]


def self_test() -> int:
    """Checks the rules on fixed examples; exit 0 when they all hold."""
    bot, pushed = {"login": "gitar-bot[bot]"}, "2026-11-30T10:00:00Z"
    ok_body = "<b>Code Review</b> <kbd>✅ Approved</kbd> <kbd>🟢 Low risk</kbd>"
    gitar_ok = [{"user": bot, "updated_at": "2026-11-30T10:05:00Z", "body": ok_body}]
    gitar_stale = [{"user": bot, "updated_at": "2026-11-30T09:55:00Z", "body": ok_body}]
    gitar_med = [{"user": bot, "updated_at": "2026-11-30T10:05:00Z", "body": ok_body.replace("🟢 Low", "🟡 Medium")}]
    pr = {"draft": False, "mergeable_state": "clean", "body": "## Not verified\nNothing\n\nRisk class: low\n"}
    green = [{"name": "CI", "status": "completed", "conclusion": "success"}]
    docs = ["medbrains/docs/guide/backups.md"]
    cases = [
        ("all four agree", pr, docs, gitar_ok, green, True),
        ("gitar medium risk", pr, docs, gitar_med, green, False),
        ("dose code", pr, ["medbrains/crates/medbrains-telehealth/src/dose_check.rs"], gitar_ok, green, False),
        ("CI workflow", pr, [".github/workflows/ci.yml"], gitar_ok, green, False),
        ("this guard", pr, ["medbrains/scripts/auto_merge_eligible.py"], gitar_ok, green, False),
        ("gitar approved an older head", pr, docs, gitar_stale, green, False),
        ("standard class", {**pr, "body": "Risk class: standard"}, docs, gitar_ok, green, False),
        ("low and standard", {**pr, "body": pr["body"] + "Risk class: standard\n"}, docs, gitar_ok, green, False),
        ("no checks yet", pr, docs, gitar_ok, [], False),
        ("a failed check", pr, docs, gitar_ok, [{"name": "X", "status": "completed", "conclusion": "failure"}], False),
        ("a running check", pr, docs, gitar_ok, [{"name": "X", "status": "in_progress"}], False),
        ("conflicting", {**pr, "mergeable_state": "dirty"}, docs, gitar_ok, green, False),
    ]
    renamed = changed_paths([{"filename": "docs/old/x.txt", "previous_filename": ".github/workflows/ci.yml"}])
    cases.append(("rename out of a sensitive path", pr, renamed, gitar_ok, green, False))
    bad = [name for name, p, f, c, k, ok in cases if (not reasons(p, f, c, k, pushed)) != ok]
    print("self-test " + ("passed" if not bad else "FAILED: " + ", ".join(bad)))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
