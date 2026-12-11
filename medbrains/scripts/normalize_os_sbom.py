#!/usr/bin/env python3
"""Normalize Debian signed kernel names in CycloneDX/SPDX SBOMs so osv-scanner matches `linux`."""

from __future__ import annotations
import json, re, sys
from pathlib import Path
from typing import Any

SIGNED_NAMES = frozenset({"linux-signed-amd64", "linux-signed-arm64"})
PURL_PKG_RE = re.compile(r"^(pkg:deb/debian/)linux-signed-(?:amd64|arm64)(?=@|$)")
UPSTREAM_RE = re.compile(r"^linux-signed-(?:amd64|arm64)(?=%40|@|$)")


def normalize_purl(purl: str) -> str:
    """Rewrite Debian signed kernel package names in a `pkg:deb/debian/` PURL to `linux`."""
    if not purl.startswith("pkg:deb/debian/"):
        return purl
    before_frag, frag_sep, frag = purl.partition("#")
    base, query_sep, query = before_frag.partition("?")
    new_base = PURL_PKG_RE.sub(r"\1linux", base)
    if not query_sep:
        return f"{new_base}{frag_sep}{frag}"
    parts = [
        f"upstream={UPSTREAM_RE.sub('linux', val)}" if key == "upstream" and eq else item
        for item in query.split("&")
        for key, eq, val in (item.partition("="),)
    ]
    return f"{new_base}?{'&'.join(parts)}{frag_sep}{frag}"


def normalize_document(doc: dict[str, Any]) -> int:
    """Normalize CycloneDX components and SPDX packages in place and return rewrite count."""
    changed = 0
    for comp in doc.get("components", []):
        if not isinstance(comp, dict):
            continue
        if comp.get("name") in SIGNED_NAMES:
            comp["name"], changed = "linux", changed + 1
        if isinstance(comp.get("purl"), str):
            new_purl = normalize_purl(comp["purl"])
            if new_purl != comp["purl"]:
                comp["purl"], changed = new_purl, changed + 1
        for prop in comp.get("properties", []):
            if isinstance(prop, dict) and prop.get("name") == "syft:metadata:source" and prop.get("value") in SIGNED_NAMES:
                prop["value"], changed = "linux", changed + 1
    for pkg in doc.get("packages", []):
        if not isinstance(pkg, dict):
            continue
        if pkg.get("name") in SIGNED_NAMES:
            pkg["name"], changed = "linux", changed + 1
        for ref in pkg.get("externalRefs", []):
            if isinstance(ref, dict) and ref.get("referenceType") == "purl" and isinstance(ref.get("referenceLocator"), str):
                new_loc = normalize_purl(ref["referenceLocator"])
                if new_loc != ref["referenceLocator"]:
                    ref["referenceLocator"], changed = new_loc, changed + 1
    return changed


def self_test() -> None:
    """Verify CycloneDX, SPDX, and PURL rewrites plus non-Debian preservation."""
    cdx = {"bomFormat": "CycloneDX", "components": [
        {"name": "linux-image-6.12.27-amd64",
         "purl": "pkg:deb/debian/linux-image-6.12.27-amd64@6.12.27-1?arch=amd64&upstream=linux-signed-amd64%406.12.27-1",
         "properties": [{"name": "syft:metadata:source", "value": "linux-signed-amd64"}]},
        {"name": "linux-signed-arm64", "purl": "pkg:deb/debian/linux-signed-arm64@6.12.27-1?arch=arm64"},
        {"name": "openssl", "purl": "pkg:deb/debian/openssl@3.0.15-1?arch=amd64"},
    ]}
    assert normalize_document(cdx) == 4 and normalize_document(cdx) == 0
    assert cdx["components"][0]["purl"].endswith("upstream=linux%406.12.27-1")
    assert cdx["components"][0]["properties"][0]["value"] == "linux"
    assert cdx["components"][1]["name"] == "linux"
    assert cdx["components"][1]["purl"] == "pkg:deb/debian/linux@6.12.27-1?arch=arm64"
    assert cdx["components"][2]["purl"] == "pkg:deb/debian/openssl@3.0.15-1?arch=amd64"
    spdx = {"spdxVersion": "SPDX-2.3", "packages": [
        {"name": "linux-signed-amd64", "externalRefs": [
            {"referenceType": "purl", "referenceLocator": "pkg:deb/debian/linux-signed-amd64@6.12.27-1?upstream=linux-signed-amd64"}
        ]}
    ]}
    assert normalize_document(spdx) == 2 and spdx["packages"][0]["name"] == "linux"
    assert spdx["packages"][0]["externalRefs"][0]["referenceLocator"] == "pkg:deb/debian/linux@6.12.27-1?upstream=linux"
    assert normalize_purl("pkg:cargo/linux-signed-amd64@1.0.0") == "pkg:cargo/linux-signed-amd64@1.0.0"
    print("normalize-os-sbom: self-test ok")


def main(argv: list[str]) -> int:
    """CLI entrypoint: run `--self-test` or normalize SBOM JSON files in place."""
    if argv == ["--self-test"]:
        self_test()
        return 0
    if not argv:
        print("usage: normalize_os_sbom.py [--self-test | SBOM.json ...]", file=sys.stderr)
        return 2
    total = 0
    for arg in argv:
        path = Path(arg)
        doc = json.loads(path.read_text(encoding="utf-8"))
        changed = normalize_document(doc)
        if changed:
            path.write_text(json.dumps(doc, indent=2) + "\n", encoding="utf-8")
        total += changed
    print(f"normalize-os-sbom: rewrote {total} field(s) across {len(argv)} file(s)")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
