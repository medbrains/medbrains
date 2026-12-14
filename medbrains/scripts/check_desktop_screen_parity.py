#!/usr/bin/env python3
"""Web-to-desktop screen parity gate (#6991): --sync/--init, --check, --require-complete, --summary [--json], --self-test."""

from __future__ import annotations

import json
import re
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
SCREENS_RS, BRICKS_RS = ROOT / "crates/medbrains-core/src/access/screens.rs", ROOT / "crates/medbrains-core/src/bricks.rs"
APP_TSX, AUTHED_TSX = ROOT / "apps/web/src/App.tsx", ROOT / "apps/web/src/AuthedRoutes.tsx"
MANIFEST = ROOT / "docs/desktop-parity-manifest.json"
ROW = re.compile(r"^\s*ScreenDef \{ (.*) \},\s*$")
FIELD = re.compile(r'(\w+): (Some\("[^"]*"\)|"[^"]*"|None|&\[\]|ScreenGroup::\w+|[A-Z_]+)')
GROUPS = {"Essential": "essential", "Advanced": "advanced", "DevOnly": "dev_only"}
BRICK = re.compile(r'brick\("([a-z_]+)", "[^"]+"|Brick \{ id: "([a-z_]+)", name: "[^"]+"')
PATH_ATTR, VALID_STATUSES, CANONICAL_GROUPS = re.compile(r'\bpath="([^"]+)"'), ("planned", "converted", "verified"), frozenset(GROUPS.values())


def parse_screens(text: str) -> list[dict]:
    """Parse canonical `ScreenDef` rows from `screens.rs` in table order."""
    return [{"path": f["route"].strip('"'), "brick": None if f["brick"] == "None" else f["brick"][6:-2],
             "group": GROUPS[f["group"].removeprefix("ScreenGroup::")]}
            for line in text.splitlines() if (m := ROW.match(line)) for f in [dict(FIELD.findall(m.group(1)))]]


def parse_bricks(text: str) -> list[str]:
    """Parse brick IDs from `bricks.rs` in table order."""
    return [a or b for a, b in BRICK.findall(text)]


def find_tag_end(text: str, start: int) -> int:
    """Return index of the closing `>` of a JSX tag, respecting braces and quotes."""
    j, brace, quote, n = start, 0, None, len(text)
    while j < n:
        ch = text[j]
        if quote:
            j += 1 if ch == "\\" and j + 1 < n else 0
            quote = None if ch == quote else quote
        elif ch in "\"'": quote = ch
        elif ch in "{}": brace += 1 if ch == "{" else -1
        elif brace == 0 and ch == ">": return j
        j += 1
    return j


def parse_jsx_routes(text: str) -> list[str]:
    """Extract normalized non-redirect, non-catch-all `<Route>` paths from JSX."""
    routes, stack, i, n = [], [], 0, len(text)
    while i < n:
        if text.startswith("</Route>", i):
            if stack: stack.pop()
            i += 8
        elif text.startswith("<Route", i) and (i + 6 == n or text[i + 6] in " \t\n\r/>"):
            j = find_tag_end(text, i + 6)
            tag, prefix = text[i : j + 1], "/".join(p for p in stack if p)
            pm, redir = PATH_ATTR.search(tag), "<Navigate" in tag
            if pm:
                raw = pm.group(1)
                full = raw if raw.startswith("/") else "/" + (f"{prefix}/{raw}" if prefix else raw)
                if not tag.endswith("/>"): stack.append(raw.strip("/"))
                elif not redir and full not in ("*", "/*"): routes.append(full)
            elif re.search(r"\bindex\b", tag) and not redir: routes.append("/" + prefix if prefix else "/")
            elif not tag.endswith("/>"): stack.append("")
            i = j + 1
        else: i += 1
    return routes


def discover_entries(screens_rs: str, bricks_rs: str, app_tsx: str, authed_tsx: str) -> tuple[list[str], list[dict]]:
    """Build ordered brick list and unified web screen/route list from Rust and TSX sources."""
    bricks, screens = parse_bricks(bricks_rs), parse_screens(screens_rs)
    prefixes = sorted(screens, key=lambda s: len(s["path"]), reverse=True)
    entries, seen = list(screens), {s["path"] for s in screens}
    for group, raw in (("subroute", parse_jsx_routes(authed_tsx)), ("public", parse_jsx_routes(app_tsx))):
        for path in raw:
            if path not in seen:
                seen.add(path)
                brick = next((p["brick"] for p in prefixes if path == p["path"] or path.startswith(p["path"] + "/")), None)
                entries.append({"path": path, "brick": brick if group == "subroute" else None, "group": group})
    return bricks, entries


def sync_manifest(entries: list[dict], existing: list[dict]) -> list[dict]:
    """Merge discovered screens with existing manifest entries, preserving status and gpui_view."""
    by_path = {e["path"]: e for e in existing}
    return [{**e, "status": (p := by_path.get(e["path"], {})).get("status", "planned"),
             **({"gpui_view": p["gpui_view"]} if p.get("gpui_view") else {})} for e in entries]


def format_manifest(entries: list[dict]) -> str:
    """Serialize manifest as compact 1-line-per-screen JSON for clean diffs."""
    return '{"schema_version": 1, "screens": [\n' + ",\n".join("  " + json.dumps(e, separators=(", ", ": ")) for e in entries) + "\n]}\n"


def validate_manifest(entries: list[dict], manifest: list[dict], bricks: list[str], root: Path, require_complete: bool = False) -> list[str]:
    """Return parity errors: missing screens, bad status/brick, broken gpui_view, or incomplete parity."""
    known, errors, by_path = set(bricks), [], {}
    for row in manifest:
        path, status, brick, view = row.get("path", ""), row.get("status"), row.get("brick"), row.get("gpui_view")
        if path in by_path: errors.append(f"duplicate manifest entry: {path}")
        by_path[path] = row
        if status not in VALID_STATUSES: errors.append(f"{path}: invalid status {status!r}")
        if brick is not None and brick not in known: errors.append(f"{path}: unknown brick {brick!r}")
        if status in ("converted", "verified") or view:
            if not view or not str(view).endswith(".rs"): errors.append(f"{path}: status {status!r} requires a .rs gpui_view path")
            elif not ((root / str(view)).is_file() or (root.parent / str(view)).is_file()):
                errors.append(f"{path}: gpui_view does not exist: {view}")
    errors += [f"missing from manifest ({e['group']}): {e['path']}" for e in entries if e["path"] not in by_path]
    if require_complete:
        errors += [f"not verified ({r.get('status')}): {r['path']}" for r in manifest if r.get("status") != "verified"]
    return errors


def build_summary(manifest: list[dict], bricks: list[str]) -> dict:
    """Compute canonical, total-route, and per-brick parity counts and percentages."""
    def stats(rows: list[dict]) -> dict:
        """Count verified, converted, planned, total, and parity percentage for a slice."""
        v, c, t = sum(r.get("status") == "verified" for r in rows), sum(r.get("status") == "converted" for r in rows), len(rows)
        return {"verified": v, "converted": c, "planned": t - v - c, "total": t, "pct": round(100.0 * v / t, 1) if t else 100.0}
    by_brick = {b: stats([r for r in manifest if r.get("brick") == b]) for b in bricks}
    by_brick["core"] = stats([r for r in manifest if r.get("brick") is None])
    return {"canonical": stats([r for r in manifest if r.get("group") in CANONICAL_GROUPS]), "all_routes": stats(manifest), "bricks": by_brick}


def print_summary(summary: dict, as_json: bool) -> None:
    """Print parity summary as JSON (`--json`) or a compact human-readable table."""
    if as_json:
        return print(json.dumps(summary, indent=2))
    c, a = summary["canonical"], summary["all_routes"]
    print(f"Desktop GPUI parity: {c['verified']}/{c['total']} screens ({c['pct']:.1f}%) | {a['verified']}/{a['total']} total routes ({a['pct']:.1f}%)")
    for brick, s in summary["bricks"].items():
        print(f"  {brick:18} {s['verified']:3}/{s['total']:<3} verified ({s['pct']:5.1f}%)  converted={s['converted']} planned={s['planned']}")


def self_test() -> None:
    """Run deterministic tests for parsing, sync, missing screens, broken gpui_view, and --require-complete."""
    rs = '    ScreenDef { code: "p", label: "P", route: "/patients", module: "p", required_permission: Some("p.l"), icon: "I", nav_key: "p", brick: Some("registration"), any_of: &[], group: ScreenGroup::Essential },\n'
    br = 'pub const BRICKS: &[Brick] = &[\n    brick("registration", "Reg", &[], &[], None),\n];\n'
    app = '<Routes><Route path="/" element={<Navigate to="/login" />} /><Route path="/login" element={<ProtectedRoute><Login /></ProtectedRoute>} /><Route path="/*" element={<Authed />} /></Routes>'
    authed = '<Route element={<Shell />}><Route path="patients" element={<P />} /><Route path="patients/:id" element={<D />} /><Route path="admin"><Route index element={<Navigate to="u" />} /><Route path="users" element={<U />} /></Route><Route path="*" element={<NF />} /></Route>'
    bricks, entries = discover_entries(rs, br, app, authed)
    assert bricks == ["registration"] and [e["path"] for e in entries] == ["/patients", "/patients/:id", "/admin/users", "/login"]
    assert entries[1]["brick"] == "registration" and entries[3]["group"] == "public"
    with tempfile.TemporaryDirectory() as tmp:
        root, view = Path(tmp), Path(tmp) / "apps/desktop-native/src/views/patients.rs"
        view.parent.mkdir(parents=True)
        view.write_text("// ok\n")
        seeded = sync_manifest(entries, [{"path": "/patients", "brick": "registration", "group": "essential", "status": "verified", "gpui_view": "apps/desktop-native/src/views/patients.rs"}])
        assert seeded[0]["status"] == "verified" and seeded[1]["status"] == "planned" and validate_manifest(entries, seeded, bricks, root) == []
        assert any("missing from manifest" in e for e in validate_manifest(entries, seeded[1:], bricks, root))
        assert any("missing from manifest" in e for e in validate_manifest(entries, seeded[:-1], bricks, root))
        assert any("does not exist" in e for e in validate_manifest(entries, [{**seeded[0], "status": "converted", "gpui_view": "apps/desktop-native/src/views/missing.rs"}, *seeded[1:]], bricks, root))
        assert any("requires a .rs gpui_view" in e for e in validate_manifest(entries, [{**seeded[0], "status": "verified", "gpui_view": None}, *seeded[1:]], bricks, root))
        assert any("not verified" in e for e in validate_manifest(entries, seeded, bricks, root, require_complete=True))
        all_done = [{**e, "status": "verified", "gpui_view": "apps/desktop-native/src/views/patients.rs"} for e in entries]
        assert validate_manifest(entries, all_done, bricks, root, require_complete=True) == [] and abs(build_summary(all_done, bricks)["canonical"]["pct"] - 100.0) < 1e-6
    print("desktop-screen-parity self-test: ok")


def main(argv: list[str]) -> int:
    """CLI entrypoint for --self-test, --init/--sync, --check, --require-complete, --summary, and --json."""
    if "--self-test" in argv:
        return self_test() or 0
    manifest_path = Path(argv[argv.index("--manifest") + 1]) if "--manifest" in argv else MANIFEST
    bricks, entries = discover_entries(SCREENS_RS.read_text(), BRICKS_RS.read_text(), APP_TSX.read_text(), AUTHED_TSX.read_text())
    existing = json.loads(manifest_path.read_text())["screens"] if manifest_path.exists() else []
    if "--init" in argv or "--sync" in argv:
        existing = sync_manifest(entries, existing)
        manifest_path.write_text(format_manifest(existing))
        print(f"wrote {manifest_path} ({len(existing)} entries)")
    if "--summary" in argv:
        print_summary(build_summary(existing, bricks), "--json" in argv)
    if "--check" in argv or "--require-complete" in argv or not argv:
        errors = [f"manifest missing: {manifest_path} (run with --sync)"] if not manifest_path.exists() else validate_manifest(entries, existing, bricks, ROOT, "--require-complete" in argv)
        if errors:
            print("desktop-screen-parity check failed:\n" + "\n".join(f"  - {e}" for e in errors))
            return 1
        print(f"desktop-screen-parity: ok ({len(existing)} tracked routes, {len(bricks)} bricks)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
