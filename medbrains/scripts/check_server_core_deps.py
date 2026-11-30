#!/usr/bin/env python3
"""medbrains-server-core stays lean: its dependencies are allowlisted, its tree has a ceiling.

    python3 scripts/check_server_core_deps.py              # check (CI)
    python3 scripts/check_server_core_deps.py --update     # owner only: record the tree as it is
    python3 scripts/check_server_core_deps.py --self-test

Most workspace crates import server-core, so whatever it depends on, they all compile. Every
direct dependency must be listed in `crates/medbrains-server-core/allowed-deps.txt` with a
reason, and the packages it can pull in (the `Cargo.lock` closure that check_size_budgets.py
uses for the kernel) may not pass `closure_ceiling`. Reads files only: no cargo run.

Growth fails. A drop passes and says what dropped, so the allowlist and ceiling can be lowered.
"""

from __future__ import annotations

import sys
import tomllib
from pathlib import Path

from check_size_budgets import ROOT, direct_dependencies, lock_closure, workspace_shipped

CRATE = ROOT / "crates" / "medbrains-server-core"
ALLOWLIST = CRATE / "allowed-deps.txt"
CEILING_KEY = "closure_ceiling"
HOW_TO_FIX = (
    "  put it in the crate that needs it, or define a trait in server-core and implement it\n"
    "  at the binary (the #6348 pattern). Raising this is the owner's call: --update, then\n"
    "  write the reason beside the new entry in allowed-deps.txt."
)


def parse_allowlist(text: str) -> tuple[dict[str, str], int]:
    """Read `name: reason` lines and the `closure_ceiling = N` line; `#` starts a comment."""
    allowed: dict[str, str] = {}
    ceiling = 0
    for raw in text.splitlines():
        line = raw.split("#", 1)[0].strip()
        if line.startswith(CEILING_KEY):
            ceiling = int(line.split("=", 1)[1])
        elif line:
            name, _, reason = line.partition(":")
            allowed[name.strip()] = reason.strip()
    return allowed, ceiling


def evaluate(
    deps: set[str], closure: int, allowed: dict[str, str], ceiling: int
) -> tuple[list[str], list[str]]:
    """Failures (new or unexplained deps, a tree over the ceiling) and notes (what dropped)."""
    failures = [f"new dependency {d}: not on the allowlist" for d in sorted(deps - allowed.keys())]
    failures += [f"{d} has no reason on the allowlist" for d in sorted(deps & allowed.keys()) if not allowed[d]]
    if closure > ceiling:
        failures.append(f"tree grew to {closure} packages, ceiling {ceiling}")
    notes = [f"dropped {d}: delete its allowlist line" for d in sorted(allowed.keys() - deps)]
    if closure < ceiling:
        notes.append(f"tree is {closure} packages, {ceiling - closure} under the ceiling: lower it")
    return failures, notes


def render_allowlist(text: str, deps: set[str], closure: int) -> str:
    """The allowlist rewritten for `--update`: dropped deps out, new ones in with an empty reason."""
    kept = []
    for raw in text.splitlines():
        line = raw.split("#", 1)[0].strip()
        if line.startswith(CEILING_KEY):
            kept.append(f"{CEILING_KEY} = {closure}")
        elif not line or line.partition(":")[0].strip() in deps:
            kept.append(raw)
    listed, _ = parse_allowlist(text)
    kept += [f"{d}:" for d in sorted(deps - listed.keys())]  # empty reason fails until written
    return "\n".join(kept) + "\n"


def measure() -> tuple[set[str], int]:
    """server-core's direct dependencies and its package closure, read from the tree."""
    workspace = tomllib.loads((ROOT / "Cargo.toml").read_text(encoding="utf-8"))
    lock = tomllib.loads((ROOT / "Cargo.lock").read_text(encoding="utf-8"))
    manifest = tomllib.loads((CRATE / "Cargo.toml").read_text(encoding="utf-8"))
    return direct_dependencies(manifest), lock_closure(lock, CRATE.name, workspace_shipped(workspace))


def self_test() -> None:
    """Adding a dep fails, dropping one passes with a note, a ceiling rise fails."""
    allowed, ceiling = parse_allowlist("# c\nclosure_ceiling = 10\naxum: http\nsqlx: db # x\n")
    assert allowed == {"axum": "http", "sqlx": "db"} and ceiling == 10
    assert evaluate({"axum", "sqlx"}, 10, allowed, ceiling) == ([], [])
    failures, _ = evaluate({"axum", "sqlx", "aws-sdk-s3"}, 10, allowed, ceiling)
    assert failures == ["new dependency aws-sdk-s3: not on the allowlist"], failures
    failures, notes = evaluate({"axum"}, 8, allowed, ceiling)
    assert failures == [] and len(notes) == 2 and "dropped sqlx" in notes[0], notes
    failures, _ = evaluate({"axum", "sqlx"}, 11, allowed, ceiling)
    assert failures == ["tree grew to 11 packages, ceiling 10"], failures
    assert evaluate({"axum"}, 1, {"axum": ""}, 1)[0] == ["axum has no reason on the allowlist"]
    new = render_allowlist("closure_ceiling = 10\naxum: http\nsqlx: db\n", {"axum", "pdf"}, 12)
    assert new == "closure_ceiling = 12\naxum: http\npdf:\n", new
    print("✓ check_server_core_deps self-test passed")


def main() -> int:
    """Check server-core against its allowlist, or rewrite the allowlist with `--update`."""
    if "--self-test" in sys.argv:
        self_test()
        return 0
    deps, closure = measure()
    text = ALLOWLIST.read_text(encoding="utf-8")
    if "--update" in sys.argv:
        ALLOWLIST.write_text(render_allowlist(text, deps, closure), encoding="utf-8")
        print(f"✓ allowlist updated: {len(deps)} deps, ceiling {closure}; write any missing reason")
        return 0
    failures, notes = evaluate(deps, closure, *parse_allowlist(text))
    for note in notes:
        print(f"  {note}")
    if failures:
        print("✗ medbrains-server-core grew:")
        print("\n".join(f"  {f}" for f in failures))
        print(HOW_TO_FIX)
        return 1
    print(f"✓ server-core stays lean ({len(deps)} deps, {closure} packages in its tree)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
