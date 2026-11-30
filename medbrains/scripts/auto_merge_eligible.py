#!/usr/bin/env python3
"""Decides whether a pull request may merge without the owner's review (owner rule, 2026-11-30).

A pull request auto-merges only when all four agree:
  1. Gitar's latest review says "Approved" and "Low risk".
  2. Its body has the line "Risk class: low".
  3. It touches no sensitive path (clinical, money, access, patient data, OS update, signing,
     migrations, CI, hooks, or these rules themselves). A fixed rule, so a confident but wrong
     AI review cannot let such a change through.
  4. Every check run finished green (success, neutral or skipped) and GitHub can merge it.
Anything else waits for the owner. Reads the pull request through `gh api`; prints the reasons and
exits 0 when eligible, 1 when not. `--self-test` checks the rules without the network.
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


def gitar_verdict(comments: list) -> tuple[str, str]:
    """The (verdict, risk) labels of Gitar's latest review comment, or ("", "") if none."""
    bodies = [c["body"] for c in comments if c.get("user", {}).get("login") == "gitar-bot[bot]"]
    if not bodies:
        return "", ""
    labels = re.findall(r"<kbd>([^<]+)</kbd>", bodies[-1].split("Code Review", 1)[-1])
    verdict = labels[0] if labels else ""  # first label after "Code Review": Approved, Blocked, ...
    risk = next((x for x in labels if "risk" in x.lower()), "")
    return verdict, risk


def reasons(pr: dict, files: list[str], comments: list, checks: list) -> list[str]:
    """Every reason this pull request must wait for the owner; empty when it may auto-merge."""
    why = []
    if pr.get("draft"):
        why.append("draft")
    if pr.get("mergeable_state") not in {"clean", "has_hooks"}:
        why.append(f"GitHub cannot merge it cleanly ({pr.get('mergeable_state')})")
    if not re.search(r"^Risk class:\s*low\s*$", pr.get("body") or "", re.IGNORECASE | re.MULTILINE):
        why.append('body does not say exactly "Risk class: low"')
    verdict, risk = gitar_verdict(comments)
    if "Approved" not in verdict or "suggestions" in verdict.lower():
        why.append(f"Gitar has not plainly approved ({verdict or 'no review'})")
    if "low" not in risk.lower():
        why.append(f"Gitar does not rate it low risk ({risk or 'no rating'})")
    touched = [f for f in files if SENSITIVE.search(f)]
    if touched:
        why.append(f"touches {len(touched)} sensitive path(s), first {touched[0]}")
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
    files = [f["filename"] for f in gh(f"{REPO}/pulls/{n}/files?per_page=100")]
    comments = gh(f"{REPO}/issues/{n}/comments?per_page=100")
    checks = gh(f"{REPO}/commits/{pr['head']['sha']}/check-runs?per_page=100")
    checks = checks["check_runs"] if isinstance(checks, dict) else [r for p in checks for r in p["check_runs"]]
    why = reasons(pr, files, comments, checks)
    print(f"#{n}: " + ("may auto-merge" if not why else "needs the owner: " + "; ".join(why)))
    return 0 if not why else 1


def self_test() -> int:
    """Checks the rules on fixed examples; exit 0 when they all hold."""
    gitar_ok = [{"user": {"login": "gitar-bot[bot]"}, "body": "<b>Code Review</b> <kbd>✅ Approved</kbd> <kbd>🟢 Low risk</kbd>"}]
    gitar_med = [{"user": {"login": "gitar-bot[bot]"}, "body": "<b>Code Review</b> <kbd>✅ Approved</kbd> <kbd>🟡 Medium risk</kbd>"}]
    pr = {"draft": False, "mergeable_state": "clean", "body": "## Not verified\nNothing\n\nRisk class: low\n"}
    green = [{"name": "CI", "status": "completed", "conclusion": "success"}]
    docs = ["medbrains/docs/guide/backups.md"]
    cases = [
        ("all four agree", pr, docs, gitar_ok, green, True),
        ("gitar medium risk", pr, docs, gitar_med, green, False),
        ("dose code", pr, ["medbrains/crates/medbrains-telehealth/src/dose_check.rs"], gitar_ok, green, False),
        ("CI workflow", pr, [".github/workflows/ci.yml"], gitar_ok, green, False),
        ("this guard", pr, ["medbrains/scripts/auto_merge_eligible.py"], gitar_ok, green, False),
        ("standard class", {**pr, "body": "Risk class: standard"}, docs, gitar_ok, green, False),
        ("a failed check", pr, docs, gitar_ok, [{"name": "X", "status": "completed", "conclusion": "failure"}], False),
        ("a running check", pr, docs, gitar_ok, [{"name": "X", "status": "in_progress"}], False),
        ("conflicting", {**pr, "mergeable_state": "dirty"}, docs, gitar_ok, green, False),
    ]
    bad = [name for name, p, f, c, k, ok in cases if (not reasons(p, f, c, k)) != ok]
    print("self-test " + ("passed" if not bad else "FAILED: " + ", ".join(bad)))
    return 1 if bad else 0


if __name__ == "__main__":
    sys.exit(main())
