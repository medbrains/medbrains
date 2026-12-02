#!/usr/bin/env python3
"""No new India literal outside an India adapter: the country-pack ratchet (RFC-WORLD-READY §5.3).

    python3 scripts/check_world_literals.py               # check (make check-world-literals)
    python3 scripts/check_world_literals.py --self-test
    python3 scripts/check_world_literals.py --update      # lower the baseline after a fix; never raises
    python3 scripts/check_world_literals.py --count       # live total outside the allow-list
    python3 scripts/check_world_literals.py --init        # write the baseline from today (owner only)

A rupee sign, `+91`, `en-IN`, `Asia/Kolkata`, a CGST label, a PIN-code regex, a bare
`toLocaleString()` or `round_dp(2)` on money each assume the hospital is in India. They move
into country packs sweep by sweep; this check stops new ones arriving meanwhile.

A genuine case says why on the line or the line before: `world-ok: <reason>` in that
language's comment (`//`, `--`, `#`, `{/* */}`). India adapters are allow-listed below, each
with its reason; adding one needs a decision file. Tests and generated files are skipped by
path, `#[cfg(test)]` bodies by `strip_test_mods`. Today's sites are counted per file and
pattern in `scripts/world_literals.baseline.json`; a count may only fall, a new file starts at 0.
"""

from __future__ import annotations

import json
import re
import subprocess
import sys
from pathlib import Path

from check_utc_today import strip_test_mods

ROOT = Path(__file__).resolve().parent.parent
BASELINE = Path(__file__).resolve().parent / "world_literals.baseline.json"
SCAN = (  # (root, suffixes)
    ("crates", (".rs", ".sql")),
    ("apps/web/src", (".ts", ".tsx")),
    ("packages", (".ts", ".tsx")),
    ("apps/ios", (".swift",)),
    ("apps/android", (".kt",)),
)
# key: (literals one of which a match contains, so most files skip the regex; pattern; suffixes or None)
PATTERNS = {
    "rupee": (("₹",), re.compile("₹"), None),
    "phone_91": (("+91", "91\"", "91'"), re.compile(r"\+91|[\"']91[\"']"), None),
    "locale_in": (("-IN", "_IN"), re.compile(r"\b(?:en|hi)[-_]IN\b"), None),
    "ist": (
        ("Kolkata", "+05:30", "IST_", "LOCAL_OFFSET_SECS", "east_opt("),
        re.compile(r"Asia/Kolkata|\+05:30|\bIST_(?:OFFSET|SECONDS)\b|\bLOCAL_OFFSET_SECS\b|east_opt\(\s*(?:19_?800|5\s*\*\s*3600)"),
        None,
    ),
    "gst_label": (("GST",), re.compile(r"(?<![A-Za-z])(?:CGST|SGST|IGST|UTGST|GSTIN)(?![A-Za-z])"), None),
    "pincode_regex": (
        ("{5}", "{6}"),
        re.compile(r"\[1-9\](?:\[0-9\]|\\+d)\{5\}|(?i:pin).{0,40}\\+d\{6\}|\\+d\{6\}.{0,40}(?i:pin)"),
        None,
    ),
    "bare_to_locale_string": ((".toLocaleString()",), re.compile(r"\.toLocaleString\(\)"), (".ts", ".tsx")),
    "round_dp_2": (("round_dp(2)",), re.compile(r"\bround_dp\(2\)"), (".rs",)),
}
MARKER = re.compile(r"world-ok:\s*\S")
SKIP = re.compile(  # tests and generated files, by path
    r"/tests?/|/__tests__/|/e2e/|/src/test/|/androidTest/|/testing/|Tests?/|_tests?\.rs$|(?<=/)tests?\.rs$"
    r"|\.(?:test|spec)\.tsx?$|Tests?\.(?:swift|kt)$|/target/|/node_modules/|/build/|generated|/\.sqlx/"
    r"|/migrations-archive/|/oracle/|/__fixtures__/|/fixtures\.rs$|/tests_[^/]*\.rs$"
)
COMMENT = re.compile(r"^\s*(?://|--|\*|/\*)")  # a comment line cites, it does not hard-code
ALLOW = {  # path prefix: why an India literal is right there
    "crates/medbrains-abdm/": "ABDM adapter: India's health exchange (stays India code)",
    "crates/medbrains-abdm-fake-gateway/": "ABDM gateway stand-in for the adapter's tests",
    "crates/medbrains-nhcx-callback/": "NHCX adapter: India's claims exchange",
    "crates/medbrains-facilities/src/nhcx_": "NHCX claim files: India's claims exchange",
    "crates/medbrains-core/src/nhcx_wire.rs": "NHCX wire format, fixed in IST by the NHA",
    "crates/medbrains-server/src/routes/abdm/": "ABDM HIP/HIU routes",
    "crates/medbrains-server/src/routes/uhi/": "UHI routes: India's open booking network",
    "crates/medbrains-platform/src/ihip.rs": "IHIP: India's disease-surveillance feed",
    "crates/medbrains-platform/src/nikshay": "Nikshay: India's TB notification feed",
    "crates/medbrains-fhir/src/nrces/": "NRCeS: India's FHIR profiles",
    "crates/medbrains-pharmacy/src/pos_gst.rs": "India GST engine; moves to the India pack in sweep S10",
    "crates/medbrains-core/src/gst_invoice_print.rs": "India GST invoice; moves to the India pack in S10",
    "crates/medbrains-print-data/src/gst_invoice.rs": "India GST invoice data; moves to the India pack in S10",
    "apps/web/src/components/abha/": "ABHA (ABDM identity) components",
    "apps/ios/MedBrainsStaff/Features/Abdm/": "ABDM screens on iOS",
    "apps/android/app-staff/src/main/kotlin/com/medbrains/staff/abdm/": "ABDM screens on Android",
}


def sites(text: str, suffix: str) -> dict[str, list[int]]:
    """Unmarked literal lines in one file, by pattern key."""
    live = [(k, h, rx) for k, (h, rx, only) in PATTERNS.items() if only is None or suffix in only]
    live = [(k, h, rx) for k, h, rx in live if any(x in text for x in h)]
    if not live:
        return {}
    if suffix == ".rs":
        text = strip_test_mods(text)
    lines = text.splitlines()
    found: dict[str, list[int]] = {}
    for n, line in enumerate(lines):
        hits = [(k, rx) for k, h, rx in live if any(x in line for x in h) and rx.search(line)]
        if hits and not (COMMENT.match(line) or MARKER.search(line) or (n and MARKER.search(lines[n - 1]))):
            for key, _ in hits:
                found.setdefault(key, []).append(n + 1)
    return found


def scanned(rel: str) -> bool:
    """True when a repo-relative path is neither a test, generated, nor an allow-listed adapter."""
    return not SKIP.search("/" + rel) and not any(rel.startswith(p) for p in ALLOW)


def scan() -> dict[str, dict[str, list[int]]]:
    """Every unmarked site in tracked or new (not ignored) files in scope, by file then pattern."""
    out = {}
    for top, suffixes in SCAN:
        cmd = ["git", "ls-files", "--cached", "--others", "--exclude-standard", "--", top]
        files = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True, check=True).stdout
        for rel in sorted(set(files.splitlines())):
            path = ROOT / rel
            if path.suffix in suffixes and scanned(rel) and path.is_file():
                found = sites(path.read_text(encoding="utf-8", errors="replace"), path.suffix)
                if found:
                    out[rel] = found
    return out


def self_test() -> None:
    """Prove each pattern trips, the marker suppresses, tests are ignored and allow-listed paths pass."""
    trips = {
        "rupee": ('label: "₹ 120"', ".tsx"), "phone_91": ('let p = format!("+91{n}");', ".rs"),
        "locale_in": ('n.toLocaleString("en-IN")', ".ts"), "ist": ('ZoneId.of("Asia/Kolkata")', ".kt"),
        "gst_label": ('Text("CGST")', ".swift"), "pincode_regex": (r'pattern: /^[1-9][0-9]{5}$/', ".ts"),
        "bare_to_locale_string": ("x.toLocaleString()", ".tsx"), "round_dp_2": ("t.round_dp(2)", ".rs"),
    }
    for key, (line, suffix) in trips.items():
        assert sites(line + "\n", suffix) == {key: [1]}, (key, sites(line + "\n", suffix))
    assert sites(r'let pin_re = Regex::new(r"^\d{6}$");' + "\n", ".rs") == {"pincode_regex": [1]}
    assert not sites(r'otp: z.string().regex(/^\d{6}$/)' + "\n", ".ts"), "an OTP is not a PIN code"
    assert not sites("let cgst_amount = 0; let x = \"INR\"; let dob = 19800101;\n", ".rs")
    assert not sites("x.round_dp(2)\n", ".ts") and not sites("x.toLocaleString()\n", ".rs")
    assert not sites('"₹" // world-ok: the India pack\n', ".rs")
    assert not sites('-- world-ok: India seed\nSELECT \'Asia/Kolkata\';\n', ".sql")
    assert not sites("/// Rule 53 of the CGST Rules, 2017\n-- '+91 98400' in a comment\n", ".rs")
    assert not sites('#[cfg(test)]\nmod tests {\n    fn f() { "₹"; }\n}\n', ".rs")
    assert not scanned("crates/medbrains-abdm/src/rules.rs") and not scanned("apps/web/src/x.test.tsx")
    assert not scanned("crates/medbrains-server/tests/a.rs") and not scanned("crates/x/src/foo_tests.rs")
    assert not scanned("apps/ios/MedBrainsStaffTests/A.swift") and scanned("crates/medbrains-billing/src/lib.rs")
    print("check_world_literals self-test: ok")


def flat(found: dict[str, dict[str, list[int]]]) -> dict[str, dict[str, int]]:
    """Site lines to counts."""
    return {f: {k: len(v) for k, v in sorted(ks.items())} for f, ks in found.items()}


def main() -> int:
    """Run the check, its self-test, the count, or lower the baseline."""
    if "--self-test" in sys.argv:
        self_test()
        return 0
    found = scan()
    counts = flat(found)
    if "--count" in sys.argv:
        print(sum(sum(ks.values()) for ks in counts.values()))
        return 0
    if "--init" in sys.argv or "--update" in sys.argv:
        base = {} if "--init" in sys.argv else json.loads(BASELINE.read_text())
        new = counts if "--init" in sys.argv else {
            f: {k: min(n, counts.get(f, {}).get(k, 0)) for k, n in ks.items()} for f, ks in base.items()
        }
        new = {f: {k: n for k, n in ks.items() if n} for f, ks in sorted(new.items())}
        BASELINE.write_text(json.dumps({f: ks for f, ks in new.items() if ks}, indent=1) + "\n")
        return 0
    base = json.loads(BASELINE.read_text())
    grew = [(f, k) for f, ks in counts.items() for k, n in ks.items() if n > base.get(f, {}).get(k, 0)]
    if grew:
        print("New India literal outside an India adapter. Use the locale/money helpers, or say why")
        print("this one is right: `world-ok: <reason>` on the line or the line before.\n")
        for f, k in grew:
            print(f"{f}: {k} {counts[f][k]} (allowed {base.get(f, {}).get(k, 0)}) at lines {found[f][k]}")
        return 1
    total = sum(sum(ks.values()) for ks in counts.values())
    print(f"world-literals: no new India literals ({total} baselined sites left)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
