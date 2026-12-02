#!/usr/bin/env python3
"""Lower check baselines after a merge, and never raise one.

    python3 scripts/lower_baselines.py              # run each ratchet's update, keep only drops
    python3 scripts/lower_baselines.py --self-test

Run by `.github/workflows/lower-baselines.yml` on every push to main, which opens a
"Lower check baselines" PR with whatever fell. Each ratchet below is updated by its
own script; the result is then judged here, independently of that script: every count
must be equal or lower, and no entry may be new. A baseline that breaks either rule is
put back exactly as it was and the run exits 1, so raising stays a hand edit the owner
reviews (docs/decisions/2026-11-30-auto-lower-baselines.md).
"""

from __future__ import annotations

import json
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
RANK = {"on_facade": 0, "partial": 1, "not_yet": 2}


def json_entries(text: str) -> dict[str, float]:
    """Flatten a JSON baseline to {path: number}; a list item or non-number leaf counts 1."""
    out: dict[str, float] = {}

    def walk(path: str, value: object) -> None:
        """Record `value` under `path`, descending into objects and lists."""
        if isinstance(value, dict):
            for key, item in value.items():
                walk(f"{path}/{key}", item)
        elif isinstance(value, list):
            for item in value:
                out[f"{path}[]={json.dumps(item, sort_keys=True)}"] = 1
        elif isinstance(value, (int, float)) and not isinstance(value, bool):
            out[path] = value
        else:
            out[f"{path}={json.dumps(value)}"] = 1

    walk("", json.loads(text))
    return out


def pair_entries(text: str) -> dict[str, float]:
    """`<key words> <count>` lines (shell size, web brick imports) to {key: count}."""
    rows = (line.rsplit(None, 1) for line in text.splitlines() if line.strip() and not line.startswith("#"))
    return {key: int(count) for key, count in rows}


def boundary_entries(text: str) -> dict[str, float]:
    """Kernel `boundary.txt` rows to sites, status rank and one entry per internal dependency."""
    out: dict[str, float] = {}
    for line in text.splitlines():
        if not line.strip() or line.startswith("#"):
            continue
        name, status, sites, deps = line.split()
        out[f"{name} sites"] = int(sites)
        out[f"{name} status"] = RANK[status]
        out.update({f"{name} dep {d}": 1 for d in deps.split(",") if deps != "-"})
    return out


# (baseline, update command relative to ROOT, parser). Only updaters that read files and
# need no build or node_modules; the rest are listed in the decision record.
RATCHETS = (
    ("crates/medbrains-kernel/boundary.txt", ["scripts/check_kernel_boundary.py", "--update"], boundary_entries),
    ("scripts/size_budgets.json", ["scripts/check_size_budgets.py", "--update"], json_entries),
    ("scripts/shell_size.baseline.txt", ["scripts/check_shell_size.py", "--update"], pair_entries),
    ("scripts/web_brick_imports.baseline.txt", ["scripts/check_web_brick_imports.py", "--update"], pair_entries),
    ("scripts/rust_size.baseline.json", ["scripts/check_rust_size.py", "--tighten"], json_entries),
    ("scripts/world_literals.baseline.json", ["scripts/check_world_literals.py", "--update"], json_entries),
)


def raises(old: dict[str, float], new: dict[str, float]) -> list[str]:
    """Every way `new` allows more than `old`: a count that rose or an entry that appeared."""
    found = [f"new entry {key}" for key in new if key not in old]
    found += [f"{key}: {old[key]} -> {new[key]}" for key in new if key in old and new[key] > old[key]]
    return found


def lower(root: Path, baseline: str, command: list[str], parse) -> str | None:
    """Run one ratchet's update under `root`; put the old file back and say why if it is not a pure drop."""
    path = root / baseline
    old = path.read_text(encoding="utf-8")
    run = subprocess.run([sys.executable, *command], cwd=root, capture_output=True, text=True, check=False)
    new = path.read_text(encoding="utf-8") if path.exists() else ""
    if run.returncode != 0:
        reason = f"update exited {run.returncode}: {(run.stdout + run.stderr).strip()[-400:]}"
    else:
        try:
            reason = "; ".join(raises(parse(old), parse(new))[:10]) or None
        except (ValueError, KeyError) as err:
            reason = f"cannot read the updated file: {err!r}"
    if reason:
        path.write_text(old, encoding="utf-8")
    return reason


def self_test() -> int:
    """Prove a drop is kept and a rise or a new entry is refused and undone."""
    assert not raises(pair_entries("a -> b 5\nc 2\n"), pair_entries("a -> b 3\n"))
    assert raises(pair_entries("a 3\n"), pair_entries("a 5\n")) == ["a: 3 -> 5"]
    assert raises(pair_entries("a 3\n"), pair_entries("a 3\nb 1\n")) == ["new entry b"]
    old = boundary_entries("x partial 4 medbrains-db\n")
    assert not raises(old, boundary_entries("x on_facade 0 -\n"))
    assert raises(old, boundary_entries("x not_yet 4 medbrains-db\n"))
    assert raises(old, boundary_entries("x partial 4 medbrains-db,medbrains-authz\n"))
    assert raises(old, boundary_entries("x partial 4 medbrains-db\ny on_facade 0 -\n"))
    budget = json_entries('{"deps": ["a", "b"], "n": 5, "web": null}')
    assert not raises(budget, json_entries('{"deps": ["a"], "n": 4, "web": null}'))
    assert raises(budget, json_entries('{"deps": ["a", "b", "c"], "n": 5, "web": null}'))
    assert raises(budget, json_entries('{"deps": ["a", "b"], "n": 5, "web": 9}'))
    assert raises(json_entries('{"f": {"x": 1}}'), json_entries('{"f": {"x": 1}, "g": {"x": 0}}'))
    with tempfile.TemporaryDirectory(prefix="mb-autobase-selftest-") as tmp:
        root = Path(tmp)
        (root / "w.py").write_text("import sys, pathlib; pathlib.Path('b.txt').write_text(sys.argv[1])\n")
        (root / "b.txt").write_text("a 5\n")
        assert lower(root, "b.txt", ["w.py", "a 3\n"], pair_entries) is None
        assert (root / "b.txt").read_text() == "a 3\n"
        assert lower(root, "b.txt", ["w.py", "a 9\n"], pair_entries) == "a: 3 -> 9"
        assert lower(root, "b.txt", ["w.py", "a 3\nb 1\n"], pair_entries) == "new entry b"
        assert (root / "b.txt").read_text() == "a 3\n"
    print("✓ self-test passed")
    return 0


def main() -> int:
    """Lower every ratchet that can be lowered; exit 1 if any update was refused."""
    if "--self-test" in sys.argv:
        return self_test()
    refused = 0
    for baseline, command, parse in RATCHETS:
        before = (ROOT / baseline).read_text(encoding="utf-8")
        reason = lower(ROOT, baseline, command, parse)
        if reason:
            refused += 1
            print(f"✗ {baseline}: left as it was (only the owner raises one): {reason}")
        elif (ROOT / baseline).read_text(encoding="utf-8") != before:
            print(f"↓ {baseline}: lowered")
        else:
            print(f"= {baseline}: unchanged")
    return 1 if refused else 0


if __name__ == "__main__":
    sys.exit(main())
