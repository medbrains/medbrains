#!/usr/bin/env python3
"""Claude Code PreToolUse hook (Bash): never start a build while one runs.

ENGINEERING.md makes `scripts/build_guard.sh` mandatory before any cargo build,
check, test or clippy: two builds on this workspace thrash, and on a laptop
can take the machine down. This turns the rule into a gate. A command that
already waits on the guard (`build_guard.sh --wait && cargo …`) passes, and
so does anything that is not a build.
"""

from __future__ import annotations

import json
import os
import re
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# Only where a command starts — the head of the line, after `&&`/`;`/`|`/`(`,
# behind `timeout N` or env assignments — so a cargo command that is merely
# mentioned (a grep pattern, a pgrep) is not mistaken for one being run.
COMMAND_START = r"(?:^|[;&|(]\s*)(?:(?:timeout\s+\d+|[A-Z_][A-Z0-9_]*=\S*)\s+)*"
BUILD = re.compile(
    COMMAND_START
    + r"(?:cargo\s+(?:\+\S+\s+)?(?:build|check|test|clippy|run|zigbuild|sqlx\s+prepare)\b"
    r"|make\s+(?:-\S+\s+)*(?:prepare-sqlx|check-sqlx|native-core|build-starter)\b)",
    re.M,
)
WAITS = re.compile(r"build_guard\.sh\s+--wait")
GH_MERGE = re.compile(COMMAND_START + r"gh\s+pr\s+merge\b([^\n;&|]*)", re.M)
ADMIN_FLAG = re.compile(r"(?:^|\s)--admin(?:\s|$)")
PR_NUM = re.compile(r"(?:^|\s)#?(\d+)(?:\s|$)")


def check_gh_pr_merge(command: str) -> int:
    """Block `gh pr merge` with `--admin` or any open Gitar/SonarCloud/CI finding."""
    match = GH_MERGE.search(command)
    if not match:
        return 0
    args = match.group(1) or ""
    if ADMIN_FLAG.search(args):
        print("Blocked: `gh pr merge --admin` is forbidden.", file=sys.stderr)
        return 2
    num_match = PR_NUM.search(args)
    pr_num = num_match.group(1) if num_match else ""
    if not pr_num:
        resolved = subprocess.run(
            ["gh", "pr", "view", "--json", "number", "-q", ".number"],
            cwd=ROOT, capture_output=True, text=True, check=False,
        )
        pr_num = resolved.stdout.strip()
    if not pr_num.isdigit():
        print("Blocked: specify the PR number (`gh pr merge <number>`) so check_ai_review_gate.py can audit it.", file=sys.stderr)
        return 2
    gate = subprocess.run(
        ["python3", "scripts/check_ai_review_gate.py", pr_num],
        cwd=ROOT, capture_output=True, text=True, check=False,
    )
    if gate.returncode == 0:
        return 0
    print(f"Blocked by AI review & coverage gate (scripts/check_ai_review_gate.py):\n{(gate.stderr or gate.stdout).strip()}", file=sys.stderr)
    return 2


def main() -> int:
    """Enforce build_guard on Cargo/Make builds and check_ai_review_gate on PR merges."""
    try:
        event = json.load(sys.stdin)
    except json.JSONDecodeError:
        return 0
    command = (event.get("tool_input") or {}).get("command") or ""
    merge_rc = check_gh_pr_merge(command)
    if merge_rc != 0:
        return merge_rc
    if not BUILD.search(command) or WAITS.search(command):
        return 0
    guard = subprocess.run(
        ["bash", "scripts/build_guard.sh"], cwd=ROOT, capture_output=True, text=True, check=False
    )
    if guard.returncode == 0:
        return 0
    print(
        "Blocked: another build is running (scripts/build_guard.sh).\n"
        f"{guard.stdout.strip()}\n\n"
        "Prefix the command with `bash scripts/build_guard.sh --wait && ` to queue "
        "behind it. Never stop someone else's build to make room.",
        file=sys.stderr,
    )
    return 2


if __name__ == "__main__":
    sys.exit(main())
