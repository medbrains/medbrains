#!/usr/bin/env python3
"""Claude Code PreToolUse hook (Bash): enforce build_guard and AI review merge gate.

1. Never start a Cargo/Make build while another build runs (`scripts/build_guard.sh`).
2. Never merge a PR (`gh ... pr merge` or REST `/pulls/<n>/merge`) with `--admin`
   or while `scripts/check_ai_review_gate.py` reports open Gitar findings, SonarCloud
   bugs/duplication/coverage failures, or failing CI checks.
"""

from __future__ import annotations

import json
import os
import re
import shlex
import subprocess
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
COMMAND_START = r"(?:^|[;&|(]\s*)(?:(?:timeout\s+\d+|[A-Z_][A-Z0-9_]*=\S*)\s+)*"
BUILD = re.compile(
    COMMAND_START
    + r"(?:cargo\s+(?:\+\S+\s+)?(?:build|check|test|clippy|run|zigbuild|sqlx\s+prepare)\b"
    r"|make\s+(?:-\S+\s+)*(?:prepare-sqlx|check-sqlx|native-core|build-starter)\b)",
    re.M,
)
WAITS = re.compile(r"build_guard\.sh\s+--wait")
GH_MERGE_CMD = re.compile(COMMAND_START + r"gh\b(?:\s+(?:-R|--repo)(?:=|\s+)\S+)?[^\n;&|]*?\bpr\s+merge\b([^\n;&|]*)", re.M)
GH_API_MERGE = re.compile(COMMAND_START + r"gh\b[^\n;&|]*?\bapi\b[^\n;&|]*/pulls/(\d+)/merge\b", re.M)
VALUE_FLAGS = {"-R", "--repo", "-b", "--body", "-F", "--body-file", "-t", "--subject", "--match-head-commit", "--author-email"}


def extract_merge_target(args_str: str) -> tuple[bool, str, str]:
    """Parse `gh pr merge` args into (has_admin, repo_override, positional_target)."""
    try:
        tokens = shlex.split(args_str)
    except ValueError:
        return True, "", ""  # Fail closed on malformed shell quoting.
    has_admin, repo, target = False, "", ""
    i = 0
    while i < len(tokens):
        tok = tokens[i]
        if tok == "--admin":
            has_admin = True
        elif tok in VALUE_FLAGS and i + 1 < len(tokens):
            if tok in ("-R", "--repo"):
                repo = tokens[i + 1]
            i += 1
        elif tok.startswith(("--repo=", "-R=")):
            repo = tok.split("=", 1)[1]
        elif tok.startswith("-"):
            pass
        elif not target:
            target = tok
        i += 1
    return has_admin, repo, target


def resolve_pr_number(target: str, repo: str) -> str:
    """Resolve a PR number, URL, branch, or current-branch PR via `gh pr view`."""
    cmd = ["gh", "pr", "view"]
    if target:
        cmd.append(target)
    if repo:
        cmd.extend(["-R", repo])
    cmd.extend(["--json", "number", "-q", ".number"])
    res = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, check=False)
    num = res.stdout.strip()
    return num if num.isdigit() else ""


def check_gh_pr_merge(command: str) -> int:
    """Block `gh ... pr merge` or REST `/pulls/<n>/merge` unless review gate passes."""
    api_match = GH_API_MERGE.search(command)
    if api_match:
        pr_num = api_match.group(1)
    else:
        match = GH_MERGE_CMD.search(command)
        if not match:
            return 0
        has_admin, repo, target = extract_merge_target(match.group(1) or "")
        if has_admin:
            print("Blocked: `gh pr merge --admin` is forbidden.", file=sys.stderr)
            return 2
        pr_num = resolve_pr_number(target, repo)
    if not pr_num:
        print("Blocked: could not resolve PR number for merge gate (`check_ai_review_gate.py`).", file=sys.stderr)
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
