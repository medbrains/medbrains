#!/usr/bin/env python3
"""Off-grid pixel spacing in web SCSS/CSS only ever goes down.

    python3 scripts/check_spacing_grid.py              # check (CI)
    python3 scripts/check_spacing_grid.py --update     # record an improvement (owner)
    python3 scripts/check_spacing_grid.py --self-test

DESIGN-RULES.md (Carbon 8px mini-unit / 4px half-step grid): padding, margin,
and gap pixel literals should be multiples of 4px (0, 4, 8, 12, 16, 20, 24...).
Hairlines (<= 2px), non-spacing properties (e.g. border widths, font sizes),
CSS custom properties, and lines with a `spacing-ok: <reason>` comment are
excluded. Off-grid literals are counted per file; a file whose count rises
fails.
"""

from __future__ import annotations

import json
import re
import sys
from decimal import Decimal
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "apps/web/src"
BASELINE = ROOT / "scripts/spacing_grid.baseline.json"

BLOCK_COMMENT = re.compile(r"/\*.*?\*/", re.S)
LINE_COMMENT = re.compile(r"(?<!:)//.*")
SPACING_PROP = re.compile(
    r"(?<![-\w])("
    r"padding(?:-(?:top|right|bottom|left|inline(?:-(?:start|end))?|block(?:-(?:start|end))?))?"
    r"|margin(?:-(?:top|right|bottom|left|inline(?:-(?:start|end))?|block(?:-(?:start|end))?))?"
    r"|(?:row-|column-|grid-)?gap"
    r")\s*:\s*([^;{}]+)"
)
PX_LITERAL = re.compile(r"(?<![\w.-])(-?\d+(?:\.\d+)?)px\b")


def strip_comments(text: str) -> tuple[str, set[int]]:
    """Strip CSS/SCSS comments preserving line numbers; return (cleaned, ok_lines)."""
    ok_lines = {i for i, line in enumerate(text.splitlines(), 1) if "spacing-ok:" in line}
    no_block = BLOCK_COMMENT.sub(lambda m: "\n" * m.group(0).count("\n"), text)
    cleaned = "\n".join(LINE_COMMENT.sub("", line) for line in no_block.splitlines())
    return cleaned, ok_lines


def is_off_grid(raw: str) -> bool:
    """Whether an absolute pixel spacing value is neither a hairline (<= 2px) nor a 4px step."""
    mag = abs(Decimal(raw))
    return mag > 2 and (mag % 4) != 0


def find_off_grid(text: str) -> list[tuple[int, str, str]]:
    """Return `(line, prop, raw_px)` for each off-grid padding/margin/gap literal in `text`."""
    cleaned, ok_lines = strip_comments(text)
    hits: list[tuple[int, str, str]] = []
    for match in SPACING_PROP.finditer(cleaned):
        prop = match.group(1)
        decl_line = cleaned.count("\n", 0, match.start(1)) + 1
        val_start = match.start(2)
        for px_match in PX_LITERAL.finditer(match.group(2)):
            val_line = cleaned.count("\n", 0, val_start + px_match.start()) + 1
            if decl_line in ok_lines or val_line in ok_lines:
                continue
            if is_off_grid(px_match.group(1)):
                hits.append((val_line, prop, f"{px_match.group(1)}px"))
    return hits


def measure() -> dict[str, list[tuple[int, str, str]]]:
    """Off-grid spacing hits for every SCSS/CSS file in the web app that has any."""
    found: dict[str, list[tuple[int, str, str]]] = {}
    paths = sorted(list(SRC.rglob("*.scss")) + list(SRC.rglob("*.css")))
    for path in paths:
        hits = find_off_grid(path.read_text(encoding="utf-8"))
        if hits:
            found[path.relative_to(ROOT).as_posix()] = hits
    return found


def self_test() -> None:
    """Fail if the scan confuses off-grid spacing with on-grid, hairlines, borders, or comments."""
    sample = "\n".join(
        [
            ".ok { padding: 0 4px 8px 16px; margin: -2px 1px 0; gap: 12px; }",
            ".hairline { margin-top: 1.5px; padding-bottom: 2px; border: 3px solid #000; }",
            ".non-spacing { border-width: 5px; width: 14px; font-size: 13px; --gap: 6px; }",
            ".exempt-a { padding: 6px 10px; /* spacing-ok: optical pill balance */ }",
            ".exempt-b { margin-left: 5px; // spacing-ok: icon alignment",
            "  /* padding: 7px; */",
            "  // gap: 9px;",
            "}",
            ".bad { padding: 3px 14px; margin-top: -6px; row-gap: 5px; padding-inline: 10px; }",
        ]
    )
    hits = find_off_grid(sample)
    assert hits == [
        (9, "padding", "3px"),
        (9, "padding", "14px"),
        (9, "margin-top", "-6px"),
        (9, "row-gap", "5px"),
        (9, "padding-inline", "10px"),
    ], f"unexpected hits: {hits}"
    multiline = ".multi {\n  padding:\n    6px\n    12px;\n}\n"
    assert find_off_grid(multiline) == [(3, "padding", "6px")]
    print("check-spacing-grid: self-test passed")


def main(argv: list[str]) -> int:
    """Compare per-file off-grid spacing counts with the baseline; any increase fails."""
    if "--self-test" in argv:
        self_test()
        return 0
    details = measure()
    counts = {file: len(hits) for file, hits in details.items()}
    if "--update" in argv:
        BASELINE.write_text(json.dumps(counts, indent=2, sort_keys=True) + "\n", encoding="utf-8")
        print(f"{len(counts)} files, {sum(counts.values())} off-grid spacing literals recorded")
        return 0
    if not BASELINE.exists():
        print(f"check-spacing-grid: baseline missing: {BASELINE}", file=sys.stderr)
        return 2
    baseline: dict[str, int] = json.loads(BASELINE.read_text(encoding="utf-8"))
    worse = 0
    for file, count in sorted(counts.items()):
        before = baseline.get(file, 0)
        if count > before:
            worse += 1
            print(f"{file}: off-grid spacing literals {before} -> {count} (use 4px/8px grid or spacing-ok: <reason>):")
            for line, prop, raw in details[file]:
                print(f"  {file}:{line}: {prop}: {raw}")
    better = sum(1 for f, v in baseline.items() if counts.get(f, 0) < v)
    if better:
        print(f"{better} file count(s) went down; lock that in with --update.")
    if not worse:
        print(f"check-spacing-grid: OK ({len(counts)} baselined files, {sum(counts.values())} literals, 0 new).")
    return 1 if worse else 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
