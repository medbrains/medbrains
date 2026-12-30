#!/usr/bin/env python3
"""Workflow (`actionlint`) and shell (`shellcheck`) ratchet for CI and pre-commit (MB-176).

    python3 medbrains/scripts/check_workflows_and_shell.py            # full repo check (CI)
    python3 medbrains/scripts/check_workflows_and_shell.py --staged   # staged files (pre-commit)
    python3 medbrains/scripts/check_workflows_and_shell.py --update   # write baseline from scan
    python3 medbrains/scripts/check_workflows_and_shell.py --self-test
"""

from __future__ import annotations

import json
import shutil
import subprocess
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parent.parent.parent
BASELINE = Path(__file__).resolve().parent / "shellcheck.baseline.json"
HOOK = "medbrains/.githooks/pre-commit"
Finding = tuple[str, int, str]  # (repo-relative path, line, detail)


def classify_paths(paths: list[str]) -> tuple[list[str], list[str]]:
    """Split repo-relative paths into (workflow files, shell scripts), skipping vendor trees."""
    workflows, shells = [], []
    for raw in sorted(set(paths)):
        p = raw.strip().removeprefix("./")
        if not p or "/vendor/" in f"/{p}" or "/node_modules/" in f"/{p}":
            continue
        if p.startswith(".github/workflows/") and p.endswith((".yml", ".yaml")):
            workflows.append(p)
        elif p.endswith(".sh") or p == HOOK:
            shells.append(p)
    return workflows, shells


def target_paths(staged: bool) -> tuple[list[str], list[str]]:
    """Return tracked workflow and shell paths, or only staged ones when `staged` is True."""
    cmd = ["git", "diff", "--cached", "--name-only", "--diff-filter=ACMR"] if staged else ["git", "ls-files"]
    out = subprocess.run(cmd, cwd=REPO, capture_output=True, text=True, check=True).stdout
    workflows, shells = classify_paths(out.splitlines())
    return [p for p in workflows if (REPO / p).is_file()], [p for p in shells if (REPO / p).is_file()]


def parse_actionlint(raw: str) -> list[Finding]:
    """Parse `actionlint -format '{{json .}}'` JSON output into findings."""
    return [
        (str(x["filepath"]).removeprefix("./"), int(x["line"]), f"[{x['kind']}] {x['message']}")
        for x in json.loads(raw or "[]")
    ]


def parse_shellcheck(raw: str) -> list[Finding]:
    """Parse `shellcheck --format=json1` JSON output into findings."""
    return [
        (str(x["file"]).removeprefix("./"), int(x["line"]), f"SC{x['code']} ({x['level']}): {x['message']}")
        for x in json.loads(raw or '{"comments":[]}').get("comments", [])
    ]


def run_tool(cmd: list[str], name: str) -> str:
    """Run a linter in REPO; return stdout on exit 0/1, else raise RuntimeError."""
    proc = subprocess.run(cmd, cwd=REPO, capture_output=True, text=True, check=False)
    if proc.returncode not in (0, 1):
        raise RuntimeError(f"{name} exited {proc.returncode}: {proc.stderr.strip()}")
    return proc.stdout


def scan(tool: str, files: list[str]) -> list[Finding]:
    """Run `actionlint` or `shellcheck` (warning+) over `files` in bounded batches."""
    found: list[Finding] = []
    for i in range(0, len(files), 150):
        batch = files[i : i + 150]
        if tool == "actionlint":
            found.extend(parse_actionlint(run_tool(["actionlint", "-format", "{{json .}}", *batch], tool)))
        else:
            found.extend(parse_shellcheck(run_tool(["shellcheck", "--format=json1", "--severity=warning", *batch], tool)))
    return found


def counts_by_file(findings: list[Finding]) -> dict[str, int]:
    """Aggregate finding counts per file, sorted by path."""
    counts: dict[str, int] = {}
    for path, _, _ in findings:
        counts[path] = counts.get(path, 0) + 1
    return dict(sorted(counts.items()))


def compare_against_baseline(findings: list[Finding], baseline: dict[str, int], tool: str) -> list[str]:
    """Return error lines for any file whose finding count exceeds its baseline."""
    errors: list[str] = []
    for path, count in counts_by_file(findings).items():
        if count > (allowed := baseline.get(path, 0)):
            errors.append(f"{tool}: {path}: {allowed} -> {count} finding(s)")
            errors.extend(f"  {p}:{ln}: {msg}" for p, ln, msg in findings if p == path)
    return errors


def self_test() -> int:
    """Verify path classification, JSON parsers, and baseline ratchet logic."""
    wf, sh = classify_paths([".github/workflows/ci.yml", "medbrains/scripts/gate.sh", HOOK, "medbrains/vendor/a.sh", "README.md"])
    assert wf == [".github/workflows/ci.yml"] and sh == [HOOK, "medbrains/scripts/gate.sh"]
    al = parse_actionlint('[{"filepath":".github/workflows/x.yml","line":9,"kind":"shellcheck","message":"SC2086"}]')
    sc = parse_shellcheck('{"comments":[{"file":"a.sh","line":4,"code":2086,"level":"warning","message":"quote"}]}')
    assert al == [(".github/workflows/x.yml", 9, "[shellcheck] SC2086")]
    assert sc == [("a.sh", 4, "SC2086 (warning): quote")]
    assert not compare_against_baseline(sc, {"a.sh": 1}, "shellcheck")
    assert not compare_against_baseline([], {"a.sh": 1}, "shellcheck")
    assert len(compare_against_baseline(sc, {}, "shellcheck")) == 2
    assert len(compare_against_baseline(sc + sc, {"a.sh": 1}, "shellcheck")) == 3
    print("check-workflows-and-shell: self-test OK")
    return 0


def main(argv: list[str]) -> int:
    """Dispatch --self-test, --update, --staged (pre-commit), or full repo check (CI)."""
    if "--self-test" in argv:
        return self_test()
    update = "--update" in argv
    staged = "--staged" in argv and not update
    workflows, shells = target_paths(staged)
    if not workflows and not shells:
        return 0
    base = json.loads(BASELINE.read_text(encoding="utf-8")) if BASELINE.exists() else {"actionlint": {}, "shellcheck": {}}
    results: dict[str, list[Finding]] = {"actionlint": [], "shellcheck": []}
    errors: list[str] = []
    for tool, files in (("actionlint", workflows), ("shellcheck", shells)):
        if not files:
            continue
        if not shutil.which(tool):
            print(f"[workflows-shell] {tool} not found; {'skipped' if staged else 'required in CI'}.", file=sys.stderr)
            if not staged:
                return 1
            continue
        results[tool] = scan(tool, files)
        errors.extend(compare_against_baseline(results[tool], base.get(tool, {}), tool))
    if update:
        data = {k: counts_by_file(v) for k, v in results.items()}
        BASELINE.write_text(json.dumps(data, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        print(f"baseline updated: {len(results['actionlint'])} actionlint, {len(results['shellcheck'])} shellcheck")
        return 0
    if errors:
        print("\n".join(errors), file=sys.stderr)
        return 1
    print(f"workflows-and-shell: OK ({len(results['actionlint'])} actionlint, {len(results['shellcheck'])} shellcheck; none new)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
