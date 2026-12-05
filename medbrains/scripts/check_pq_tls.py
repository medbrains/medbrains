#!/usr/bin/env python3
"""TLS stays post-quantum: no `ring` provider, and the front offers X25519MLKEM768 first.

    python3 scripts/check_pq_tls.py               # check (make check-pq-tls)
    python3 scripts/check_pq_tls.py --self-test

rustls's `ring` provider has no ML-KEM, so whatever is built on it is classical (harvest now,
decrypt later). Fails on: a built package turning on `rustls/ring` through any chain of features
and not in `pq_tls_allowlist.txt` (reason + unexpired date); `rustls::crypto::ring` in our
source; the proxy losing aws-lc-rs, `prefer-post-quantum` or its hybrid-first handshake test.
Reads `cargo metadata` (compiles nothing). See docs/security/PQ-TLS.md.
"""

from __future__ import annotations

import datetime
import fnmatch
import json
import re
import subprocess
import sys
import tomllib
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ALLOWLIST = ROOT / "scripts" / "pq_tls_allowlist.txt"
ALLOW_LINE = re.compile(r"(?P<from>\S+) (?P<dep>[^\s\[]+)\[(?P<feature>[^\]]+)\] until (?P<expires>\S+): (?P<reason>.*)")
PROXY = ROOT / "crates" / "medbrains-proxy"
RING_SOURCE = re.compile(r"\bcrypto::ring\b")
PROXY_TEST = "fn the_front_lists_hybrid_post_quantum_first"


class Graph:
    """The resolved dependency graph, asking one question: does this feature reach rustls/ring?"""

    def __init__(self, meta: dict) -> None:
        """Index packages by id and each node's resolved dependencies by extern name."""
        self.packages = {p["id"]: p for p in meta["packages"]}
        self.nodes = {n["id"]: n for n in meta["resolve"]["nodes"]}
        self.members = set(meta["workspace_members"])
        self.memo: dict[tuple[str, str], bool] = {}

    def resolved(self, pkg_id: str, name: str) -> list[str]:
        """Ids of the dependency `name` (as declared) that the resolver actually picked."""
        want = name.replace("-", "_")
        return [d["pkg"] for d in self.nodes[pkg_id]["deps"] if d["name"] == want]

    def declarations(self, pkg_id: str, name: str | None = None) -> list[tuple[dict, str]]:
        """(declaration, resolved id) pairs, every dependency or only the one named."""
        out = []
        for dep in self.packages[pkg_id]["dependencies"]:
            key = dep.get("rename") or dep["name"]
            if name is None or key == name:
                out += [(dep, dep_id) for dep_id in self.resolved(pkg_id, key)]
        return out

    def is_on(self, pkg_id: str, dep: dict) -> bool:
        """Is this declaration built? Required, or optional and switched on by an active feature."""
        key = dep.get("rename") or dep["name"]
        if not dep["optional"]:
            return True
        active = self.nodes[pkg_id]["features"]
        table = self.packages[pkg_id]["features"]
        entries = {e for f in active for e in table.get(f, [])}
        return key in active or f"dep:{key}" in entries or any(e.startswith(f"{key}/") for e in entries)

    def active(self) -> set[str]:
        """Packages actually built: reachable from the workspace over declarations that are on.

        `cargo metadata` lists the whole lockfile, optional dependencies nobody switched on
        included; only node features say what is built.
        """
        seen, todo = set(self.members), list(self.members)
        while todo:
            parent = todo.pop()
            for dep, dep_id in self.declarations(parent):
                if dep_id not in seen and self.is_on(parent, dep):
                    seen.add(dep_id)
                    todo.append(dep_id)
        return seen

    def requested(self, dep: dict) -> list[str]:
        """The features a declaration asks for, `default` included unless switched off."""
        return list(dep["features"]) + (["default"] if dep["uses_default_features"] else [])

    def declaration_reaches(self, pkg_id: str, name: str) -> bool:
        """Does turning on dependency `name` of this package, as declared, reach rustls/ring?"""
        return any(
            self.reaches(dep_id, f)
            for dep, dep_id in self.declarations(pkg_id, name)
            for f in self.requested(dep)
        )

    def reaches(self, pkg_id: str, feature: str) -> bool:
        """Memoised walk of the feature tables; a cycle counts as not reaching."""
        key = (pkg_id, feature)
        if key not in self.memo:
            self.memo[key] = False
            self.memo[key] = self._expand(pkg_id, feature)
        return self.memo[key]

    def _expand(self, pkg_id: str, feature: str) -> bool:
        """One step of `reaches`: the feature's own entries, or the optional dependency it names."""
        package = self.packages[pkg_id]
        if package["name"] == "rustls" and feature == "ring":
            return True
        if feature not in package["features"]:
            return self.declaration_reaches(pkg_id, feature)
        for entry in package["features"][feature]:
            if entry.startswith("dep:"):
                hit = self.declaration_reaches(pkg_id, entry[4:])
            elif "/" in entry:
                dep, sub = entry.split("/", 1)
                weak = dep.endswith("?")
                dep = dep.rstrip("?")
                decls = self.declarations(pkg_id, dep)
                if weak and not any(self.is_on(pkg_id, d) for d, _ in decls):
                    continue
                hit = any(self.reaches(i, sub) for _, i in decls)
                hit = hit or (not weak and self.declaration_reaches(pkg_id, dep))
            else:
                hit = self.reaches(pkg_id, entry)
            if hit:
                return True
        return False

    def findings(self) -> set[tuple[str, str, str]]:
        """(declaring package, dependency, feature) for every declaration that reaches ring."""
        out = set()
        for pkg_id in self.active():
            name = self.packages[pkg_id]["name"]
            for dep, dep_id in self.declarations(pkg_id):
                if not self.is_on(pkg_id, dep):
                    continue
                for feature in self.requested(dep):
                    if self.reaches(dep_id, feature):
                        out.add((name, dep["name"], feature))
            if pkg_id in self.members:
                for feature in self.nodes[pkg_id]["features"]:
                    if self.reaches(pkg_id, feature):
                        out.add((name, name, feature))
        return out


def parse_allowlist(text: str, today: datetime.date) -> tuple[list[dict], list[str]]:
    """Entries still in force, and failures for lines malformed, expired or missing a reason."""
    live, failures = [], []
    for raw in text.splitlines():
        line = raw.split("#", 1)[0].strip()
        match = ALLOW_LINE.fullmatch(line)
        if not line:
            continue
        if not match or not match["reason"].strip():
            failures.append(f"allowlist line needs `from dep[feature] until date: reason`: {line}")
        elif datetime.date.fromisoformat(match["expires"]) < today:
            failures.append(f"allowlist {line.split(' until')[0]}: expired, fix it or argue it again")
        else:
            live.append(match.groupdict())
    return live, failures


def unallowed(findings: set[tuple[str, str, str]], allow: list[dict]) -> tuple[list[str], list[str]]:
    """Findings no entry covers, and entries that cover nothing (delete them)."""
    used: set[int] = set()
    bad: dict[str, list[str]] = {}
    for src, dep, feature in sorted(findings):
        want = {"from": src, "dep": dep, "feature": feature}
        hits = [i for i, e in enumerate(allow) if all(fnmatch.fnmatchcase(v, e[k]) for k, v in want.items())]
        used.update(hits)
        if not hits:
            bad.setdefault(f"{dep}[{feature}]", []).append(src)
    stale = [f"{e['from']} -> {e['dep']}[{e['feature']}]" for i, e in enumerate(allow) if i not in used]
    return [f"{k} turns on ring TLS, declared by {', '.join(v)}" for k, v in bad.items()], stale


def ring_in_source(files: dict[str, str]) -> list[str]:
    """`path:line` for every use of rustls's ring provider in our Rust source."""
    return [
        f"{path}:{number}: uses the ring provider (no post-quantum key exchange)"
        for path, text in files.items()
        for number, line in enumerate(text.splitlines(), 1)
        if RING_SOURCE.search(line) and not line.lstrip().startswith("//")
    ]


def proxy_problems(cargo_toml: str, sources: dict[str, str]) -> list[str]:
    """Why the proxy might no longer offer X25519MLKEM768 first; empty when it does."""
    rustls = tomllib.loads(cargo_toml).get("dependencies", {}).get("rustls", {})
    features = set(rustls.get("features", [])) if isinstance(rustls, dict) else set()
    out = [f"proxy rustls lacks `{f}`" for f in ("aws_lc_rs", "prefer-post-quantum") if f not in features]
    tls = sources.get("src/front/tls.rs", "")
    if not all(s in tls for s in ("builder_with_provider(Arc::new(default_provider()))", "aws_lc_rs::default_provider")):
        out.append("src/front/tls.rs no longer builds its ServerConfig on aws_lc_rs::default_provider()")
    out += [f"{p}: sets kx_groups" for p, t in sources.items() if "kx_groups" in t and not p.endswith("_tests.rs")]
    if not any(PROXY_TEST in t for t in sources.values()):
        out.append(f"the handshake test `{PROXY_TEST[3:]}` is gone")
    return out


def rust_sources(root: Path) -> dict[str, str]:
    """Every .rs file of ours under crates/ and apps/, vendored code and build output skipped."""
    skip = {"target", "vendor", "node_modules", ".build", "build"}
    return {
        str(p.relative_to(ROOT)): p.read_text(encoding="utf-8", errors="replace")
        for base in ("crates", "apps")
        for p in (root / base).rglob("*.rs")
        if not skip & set(p.relative_to(root).parts)
    }


def load_metadata() -> dict:
    """`cargo metadata` with every workspace feature on: what any build of ours could link."""
    cmd = ["cargo", "metadata", "--locked", "--all-features", "--format-version", "1"]
    return json.loads(subprocess.run(cmd, cwd=ROOT, check=True, capture_output=True, text=True).stdout)


def main() -> int:
    """Run every check, print what fails and what can be deleted from the allowlist."""
    allow, failures = parse_allowlist(ALLOWLIST.read_text(), datetime.date.today())
    bad, stale = unallowed(Graph(load_metadata()).findings(), allow)
    failures += bad + ring_in_source(rust_sources(ROOT))
    proxy = {str(p.relative_to(PROXY)): p.read_text() for p in (PROXY / "src").rglob("*.rs")}
    failures += proxy_problems((PROXY / "Cargo.toml").read_text(), proxy)
    for line in stale:
        print(f"note: allowlist entry covers nothing now, delete it: {line}")
    for line in failures:
        print(f"FAIL {line}")
    if failures:
        print("Fix: use rustls's aws-lc-rs provider (the default); see docs/security/PQ-TLS.md.")
        return 1
    print(f"pq-tls: ok ({len(allow)} allowlist entries in force)")
    return 0


def fake_metadata(ring: bool) -> dict:
    """app -> sqlx -> sqlx-core -> rustls with sqlx's real feature names, on ring or aws-lc-rs.

    app also uses `sentry`, whose weak `ureq?/rustls` points at a ring user nobody switched on.
    """
    def pkg(name: str, features: dict, deps: list[tuple[str, list[str], bool]]) -> dict:
        """One package: its feature table and its (name, features, optional) declarations."""
        return {"id": name, "name": name, "features": features, "dependencies": [
            {"name": d, "rename": None, "features": f, "uses_default_features": False, "optional": o}
            for d, f, o in deps]}

    feature = "tls-rustls" if ring else "tls-rustls-aws-lc-rs"
    packages = [
        pkg("app", {}, [("sqlx", [feature], False), ("sentry", ["rustls"], False)]),
        pkg("sqlx", {"tls-rustls": ["tls-rustls-ring"], "tls-rustls-ring": ["sqlx-core/_ring"],
                     "tls-rustls-aws-lc-rs": ["sqlx-core/_aws"]}, [("sqlx-core", [], False)]),
        pkg("sqlx-core", {"_ring": ["rustls?/ring", "dep:rustls"], "_aws": ["dep:rustls"]},
            [("rustls", [], True)]),
        pkg("sentry", {"rustls": ["ureq?/rustls"]}, [("ureq", [], True)]),
        pkg("ureq", {}, [("rustls", ["ring"], False)]),
        pkg("rustls", {"ring": []}, []),
    ]
    active = {"sqlx": ["tls-rustls", "tls-rustls-ring"] if ring else [feature],
              "sqlx-core": ["_ring" if ring else "_aws"], "sentry": ["rustls"]}
    nodes = [{"id": p["id"], "features": active.get(p["id"], []),
              "deps": [{"name": d["name"].replace("-", "_"), "pkg": d["name"]} for d in p["dependencies"]]}
             for p in packages]
    return {"packages": packages, "resolve": {"nodes": nodes}, "workspace_members": ["app"]}


def self_test() -> int:
    """Synthetic graphs and files: each rule fires on its bad case and stays quiet on the good."""
    assert Graph(fake_metadata(ring=True)).findings() == {("app", "sqlx", "tls-rustls")}
    assert Graph(fake_metadata(ring=False)).findings() == set()
    today = datetime.date(2026, 12, 3)
    allow_text = "app sqlx[tls-*] until 2027-01-01: r\nx y[z] until 2026-12-01: r\nx y[z] until 2027-12-01: \n# c"
    live, fails = parse_allowlist(allow_text, today)
    assert len(live) == 1 and len(fails) == 2, fails
    assert parse_allowlist("sqlx until 2027-01-01: no brackets", today)[1]
    assert unallowed({("app", "sqlx", "tls-rustls")}, live) == ([], [])
    assert unallowed({("a", "rustls", "ring"), ("b", "rustls", "ring")}, live)[0] == [
        "rustls[ring] turns on ring TLS, declared by a, b"
    ]
    assert unallowed(set(), live)[1] == ["app -> sqlx[tls-*]"]
    assert ring_in_source({"a.rs": "let p = rustls::crypto::ring::default_provider();"})
    assert not ring_in_source({"a.rs": "// not rustls::crypto::ring here\nuse aws_lc_rs;"})
    good_toml = '[dependencies]\nrustls = { version = "0.23", features = ["aws_lc_rs", "prefer-post-quantum"] }\n'
    good_src = {
        "src/front/tls.rs": "use rustls::crypto::aws_lc_rs::default_provider;\n"
        "ServerConfig::builder_with_provider(Arc::new(default_provider()))",
        "src/front/tls_tests.rs": f"{PROXY_TEST}() {{ kx_groups }}",
    }
    assert proxy_problems(good_toml, good_src) == []
    assert len(proxy_problems(good_toml.replace(', "prefer-post-quantum"', ""), good_src)) == 1
    assert len(proxy_problems(good_toml, {**good_src, "src/x.rs": "kx_groups: vec![X25519]"})) == 1
    assert len(proxy_problems(good_toml, {"src/front/tls.rs": good_src["src/front/tls.rs"]})) == 1
    print("check_pq_tls self-test: ok")
    return 0


if __name__ == "__main__":
    sys.exit(self_test() if "--self-test" in sys.argv else main())
