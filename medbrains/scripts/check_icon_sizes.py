#!/usr/bin/env python3
"""Tabler icons off the Carbon size grid only ever go down.

    python3 scripts/check_icon_sizes.py              # check (CI)
    python3 scripts/check_icon_sizes.py --update     # record an improvement (owner)
    python3 scripts/check_icon_sizes.py --self-test

docs/CARBON-ICONOGRAPHY-RULES.md: icons are 16, 20, 24 or 32 px with a ~1.5-2px stroke
(Material's 24dp default and Apple's text-scaled SF Symbols sit on the same steps). A
literal `size={N}` or `stroke={N}` on an icon imported from @tabler/icons-react outside
that set is counted per file; a file whose count rises fails. Sizes passed through a
variable are not judged here; the rendered size is checked by the layout ratchet
(apps/web/e2e/mock/ui-layout-ratchet.spec.ts, rule `icon-size`).
"""

import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "apps/web/src"
BASELINE = ROOT / "scripts/icon_sizes_baseline.json"

SIZES = {16, 20, 24, 32}
STROKE_MIN, STROKE_MAX = 1.5, 2.0
IMPORT = re.compile(r"import\s*(?:type\s*)?\{([^}]*)\}\s*from\s*[\"']@tabler/icons-react[\"']")
LITERAL = re.compile(r"\b(size|stroke)=\{\s*([0-9]*\.?[0-9]+)\s*\}")


def tabler_names(text: str) -> set[str]:
    """The local names a file binds from @tabler/icons-react (after any `as` rename)."""
    names: set[str] = set()
    for block in IMPORT.findall(text):
        for part in block.split(","):
            part = part.strip()
            if part:
                names.add(part.split(" as ")[-1].strip())
    return names


def off_grid(text: str) -> dict[str, int]:
    """How many tabler icon tags in one file set a literal size or stroke off the grid."""
    found = {"size": 0, "stroke": 0}
    names = tabler_names(text)
    if not names:
        return found
    tag = re.compile(r"<(" + "|".join(map(re.escape, sorted(names))) + r")\b([^<>]*?)/?>", re.S)
    for _, attrs in tag.findall(text):
        for prop, raw in LITERAL.findall(attrs):
            value = float(raw)
            bad = value not in SIZES if prop == "size" else not STROKE_MIN <= value <= STROKE_MAX
            found[prop] += bad
    return found


def measure() -> dict[str, dict[str, int]]:
    """Off-grid counts for every TSX file in the web app that has any, tests excluded."""
    totals: dict[str, dict[str, int]] = {}
    for path in sorted(SRC.rglob("*.tsx")):
        if ".test." in path.name:
            continue
        counts = off_grid(path.read_text(encoding="utf-8"))
        if any(counts.values()):
            totals[str(path.relative_to(ROOT))] = counts
    return totals


def self_test() -> None:
    """Fail if the scan stops telling an off-grid icon from an allowed one or a non-icon."""
    head = 'import { IconX, IconStar as Star } from "@tabler/icons-react";\n'
    assert off_grid(head + "<IconX size={18} />") == {"size": 1, "stroke": 0}
    assert off_grid(head + "<Star size={16} stroke={1.5} />") == {"size": 0, "stroke": 0}
    assert off_grid(head + "<IconX\n  size={20}\n  stroke={2.5}\n/>") == {"size": 0, "stroke": 1}
    assert off_grid(head + "<Loader size={18} />") == {"size": 0, "stroke": 0}
    assert off_grid("<IconX size={18} />") == {"size": 0, "stroke": 0}
    print("self-test passed")


def main() -> int:
    """Compare per-file counts with the baseline; a rise in any file fails."""
    if "--self-test" in sys.argv:
        self_test()
        return 0
    now = measure()
    if "--update" in sys.argv:
        BASELINE.write_text(json.dumps(now, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        print(f"{len(now)} files, {sum(sum(c.values()) for c in now.values())} off-grid icons recorded")
        return 0
    baseline = json.loads(BASELINE.read_text(encoding="utf-8"))
    worse = 0
    for file, counts in now.items():
        for prop, value in counts.items():
            before = baseline.get(file, {}).get(prop, 0)
            if value > before:
                worse += 1
                print(f"{file}: icon {prop} off the 16/20/24/32 grid {before} -> {value}. "
                      "Use 16, 20, 24 or 32 (stroke 1.5-2); see docs/CARBON-ICONOGRAPHY-RULES.md.")
    better = sum(1 for f, c in baseline.items() for p, v in c.items() if now.get(f, {}).get(p, 0) < v)
    if better:
        print(f"{better} file counts went down; the owner can lock that in with --update.")
    return 1 if worse else 0


if __name__ == "__main__":
    sys.exit(main())
