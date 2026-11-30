#!/usr/bin/env python3
"""Findings from actionlint, shellcheck, typos and knip may only fall (MB-171..MB-178).

    actionlint -format '{{json .}}' | python3 medbrains/scripts/lint_ratchet.py actionlint
    shellcheck -f json1 FILE... | python3 medbrains/scripts/lint_ratchet.py shellcheck --changed origin/main
    typos --format json | python3 medbrains/scripts/lint_ratchet.py typos --changed origin/main
    (cd medbrains && knip --reporter json) | python3 medbrains/scripts/lint_ratchet.py knip
    ... | python3 medbrains/scripts/lint_ratchet.py TOOL --update   # write or tighten the baseline
    python3 medbrains/scripts/lint_ratchet.py --self-test

Each tool found something on the day it was added. Fixing all of it in one pull request would
touch hundreds of files nobody asked to change, so the findings of that day are recorded in
`lint_baselines/TOOL.json`, counted per file and per rule (a shellcheck code, a misspelt word, a
knip issue type and symbol). Counts, not lines, so an edit that moves a finding down a file
still passes. A count above its baseline fails, and so does any finding the baseline does not
name. A count below it is reported, and `--update` lowers the baseline to match; `--update`
never raises a count, so raising one means editing the JSON by hand, which the owner reviews.

`--changed BASE` judges only the files changed since the merge base with BASE, so a pull request
answers for the files it touched (typos and shellcheck run on changed files, per MB-176/177).
Paths are repository-relative whichever directory the tool ran in.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from collections import Counter
from collections.abc import Callable
from pathlib import Path

HERE = Path(__file__).resolve().parent
REPO = HERE.parent.parent
BASELINES = HERE / "lint_baselines"

Finding = tuple[str, str]  # (repository-relative file, rule key)


def parse_actionlint(text: str) -> list[Finding]:
    """actionlint's `{{json .}}` output; a shellcheck finding inside a `run:` keys on its SC code."""
    out = []
    for err in json.loads(text or "[]"):
        code = re.search(r"\b(SC\d{4})\b", err["message"])
        out.append((err["filepath"], code[1] if code else err["kind"]))
    return out


def parse_shellcheck(text: str) -> list[Finding]:
    """shellcheck's `-f json1` output, keyed on the SC code."""
    data = json.loads(text or '{"comments": []}')
    return [(c["file"], f"SC{c['code']}") for c in data["comments"]]


def parse_typos(text: str) -> list[Finding]:
    """typos' `--format json` lines, keyed on the misspelt word; other line types are skipped."""
    out = []
    for line in text.splitlines():
        try:
            row = json.loads(line)
        except json.JSONDecodeError:
            continue
        if row.get("type") == "typo":
            out.append((row["path"].removeprefix("./"), row["typo"]))
    return out


def parse_knip(text: str) -> list[Finding]:
    """knip's `--reporter json`, run in medbrains/, keyed on issue type and symbol name."""
    out = []
    for issue in json.loads(text or '{"issues": []}')["issues"]:
        file = f"medbrains/{issue['file']}"
        for kind, items in issue.items():
            if not isinstance(items, list):
                continue
            for item in items:
                # `duplicates` is a list of lists of exports that are the same symbol.
                names = [i["name"] for i in item] if isinstance(item, list) else [item["name"]]
                out.append((file, f"{kind}:{'='.join(names)}"))
    return out


PARSERS: dict[str, Callable[[str], list[Finding]]] = {
    "actionlint": parse_actionlint,
    "shellcheck": parse_shellcheck,
    "typos": parse_typos,
    "knip": parse_knip,
}


def count(findings: list[Finding]) -> dict[str, dict[str, int]]:
    """Map file -> rule key -> number of findings."""
    out: dict[str, dict[str, int]] = {}
    for (file, key), n in sorted(Counter(findings).items()):
        out.setdefault(file, {})[key] = n
    return out


def compare(found: dict, baseline: dict) -> tuple[list[str], list[str]]:
    """Return (over-baseline lines, under-baseline lines)."""
    over, under = [], []
    keys = {(f, k) for f, ks in found.items() for k in ks} | {(f, k) for f, ks in baseline.items() for k in ks}
    for file, key in sorted(keys):
        n, allowed = found.get(file, {}).get(key, 0), baseline.get(file, {}).get(key, 0)
        if n > allowed:
            over.append(f"  {file}: {key} x{n} (baseline {allowed})")
        elif n < allowed:
            under.append(f"  {file}: {key} x{n} (baseline {allowed})")
    return over, under


def tighten(found: dict, baseline: dict | None) -> dict:
    """The lower of each count; with no baseline yet, the counts found."""
    if baseline is None:
        return found
    out: dict[str, dict[str, int]] = {}
    for file, keys in baseline.items():
        for key, allowed in keys.items():
            n = min(allowed, found.get(file, {}).get(key, 0))
            if n:
                out.setdefault(file, {})[key] = n
    return out


def only(files: set[str], counts: dict) -> dict:
    """The part of a count map that is about the given files."""
    return {f: ks for f, ks in counts.items() if f in files}


def changed_files(base: str) -> set[str]:
    """Files changed between the merge base with `base` and HEAD, repository-relative."""
    diff = subprocess.run(
        ["git", "diff", "--name-only", f"{base}...HEAD"], cwd=REPO, capture_output=True, text=True, check=True
    )
    return set(diff.stdout.split())


def write_baseline(path: Path, counts: dict) -> None:
    """One file per line, sorted, so a baseline change reads as a small diff."""
    rows = [f"  {json.dumps(k)}: {json.dumps(v, sort_keys=True)}" for k, v in sorted(counts.items())]
    path.write_text("{\n" + ",\n".join(rows) + "\n}\n", encoding="utf-8")


def self_test() -> int:
    """Each parser on a sample, and the ratchet's answers."""
    al = [{"message": "shellcheck reported issue in this script: SC2086:info:1:1: quote", "filepath": "a.yml", "kind": "shellcheck"},
          {"message": "bad uses", "filepath": "a.yml", "kind": "workflow-call"}]
    assert parse_actionlint(json.dumps(al)) == [("a.yml", "SC2086"), ("a.yml", "workflow-call")]
    assert parse_shellcheck('{"comments": [{"file": "x.sh", "code": 2046}]}') == [("x.sh", "SC2046")]
    assert parse_typos('{"type":"typo","path":"./a.md","typo":"xyz"}\nnoise\n{"type":"binary_file"}') == [("a.md", "xyz")]
    kn = {"issues": [{"file": "apps/web/x.ts", "exports": [{"name": "a"}], "duplicates": [[{"name": "b"}, {"name": "c"}]], "owners": "x"}]}
    assert parse_knip(json.dumps(kn)) == [("medbrains/apps/web/x.ts", "exports:a"), ("medbrains/apps/web/x.ts", "duplicates:b=c")]
    found = count([("a.sh", "SC2086"), ("a.sh", "SC2086")])
    assert found == {"a.sh": {"SC2086": 2}}
    assert compare(found, {"a.sh": {"SC2086": 2}}) == ([], [])
    assert compare(found, {"a.sh": {"SC2086": 1}})[0] == ["  a.sh: SC2086 x2 (baseline 1)"]
    assert compare({}, found)[1] == ["  a.sh: SC2086 x0 (baseline 2)"]
    assert tighten({"a.sh": {"SC2086": 9}}, found) == found and tighten({}, found) == {}
    assert only({"b.sh"}, found) == {}
    print("lint-ratchet: self-test passed")
    return 0


def main(argv: list[str]) -> int:
    """Read one tool's output on stdin and hold it to that tool's baseline."""
    if "--self-test" in argv:
        return self_test()
    if not argv or argv[0] not in PARSERS:
        print(f"usage: lint_ratchet.py {{{','.join(PARSERS)}}} [--changed BASE] [--update]")
        return 2
    tool = argv[0]
    path = BASELINES / f"{tool}.json"
    found = count(PARSERS[tool](sys.stdin.read()))
    baseline = json.loads(path.read_text(encoding="utf-8")) if path.exists() else None
    if "--update" in argv:
        new = tighten(found, baseline)
        write_baseline(path, new)
        print(f"lint-ratchet {tool}: baseline written, {sum(map(len, new.values()))} entries")
        return 0
    baseline = baseline or {}
    if "--changed" in argv:
        files = changed_files(argv[argv.index("--changed") + 1])
        found, baseline = only(files, found), only(files, baseline)
    over, under = compare(found, baseline)
    if under:
        print(f"lint-ratchet {tool}: fewer findings than the baseline (good):\n" + "\n".join(under))
        print(f"Tighten it: rerun with --update and commit medbrains/scripts/lint_baselines/{tool}.json.\n")
    if over:
        print(f"lint-ratchet {tool}: new findings:\n" + "\n".join(over))
        print("\nFix them. Only a finding the tool has wrong goes in the baseline, by hand, for review.")
        return 1
    total = sum(n for keys in found.values() for n in keys.values())
    print(f"lint-ratchet {tool}: {total} findings, none beyond the baseline")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
