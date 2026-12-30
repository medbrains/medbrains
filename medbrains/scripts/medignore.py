#!/usr/bin/env python3
"""Scoped, auditable path ignores for hygiene/size checks only (`.medignore`).

Format (one entry per line, `# <reason>` required):
    <rule>: <glob>  # <reason>

Only the 4 hygiene rules in `ALLOWED_RULES` are permitted. Security, authz,
secret-scanning, and safety checks can never be ignored via `.medignore`.

    python3 medbrains/scripts/medignore.py --check
    python3 medbrains/scripts/medignore.py --self-test
"""

from __future__ import annotations

import functools
import re
import sys
from collections.abc import Mapping, Sequence
from pathlib import Path

ALLOWED_RULES = frozenset({"pr-size", "rust-size", "web-size", "docs-new-fn"})
REPO_ROOT = Path(__file__).resolve().parent.parent.parent
DEFAULT_PATH = REPO_ROOT / ".medignore"


class MedignoreError(ValueError):
    """Raised when `.medignore` contains invalid syntax or a disallowed rule."""


def _normalize_path(raw: str) -> str:
    """Normalize a repo or medbrains-relative POSIX path, stripping leading `./`."""
    text = raw.replace("\\", "/")
    root_prefix = REPO_ROOT.as_posix().rstrip("/") + "/"
    if text.startswith(root_prefix):
        text = text[len(root_prefix) :]
    while text.startswith("./"):
        text = text[2:]
    return re.sub(r"/+", "/", text)


@functools.lru_cache(maxsize=256)
def _glob_to_regex(pattern: str) -> re.Pattern[str]:
    """Compile a path glob (`**`, `*`, `?`) into an anchored regular expression."""
    out: list[str] = ["^"]
    i, n = 0, len(pattern)
    while i < n:
        if pattern.startswith("**/", i) and (i == 0 or pattern[i - 1] == "/"):
            out.append("(?:.+/)?")
            i += 3
        elif pattern.startswith("**", i):
            out.append(".*")
            i += 2
        elif pattern[i] == "*":
            out.append("[^/]*")
            i += 1
        elif pattern[i] == "?":
            out.append("[^/]")
            i += 1
        else:
            out.append(re.escape(pattern[i]))
            i += 1
    out.append("$")
    return re.compile("".join(out))


def matches_glob(path: str, pattern: str) -> bool:
    """Return True when `path` matches `pattern` (handles `./` and `medbrains/` forms)."""
    norm_path = _normalize_path(path)
    norm_pat = _normalize_path(pattern)
    regex = _glob_to_regex(norm_pat)
    if regex.fullmatch(norm_path):
        return True
    if norm_pat.startswith("medbrains/") and not norm_path.startswith("medbrains/"):
        return bool(regex.fullmatch(f"medbrains/{norm_path}"))
    return False


def parse_text(text: str, source: str = ".medignore") -> dict[str, tuple[str, ...]]:
    """Parse `.medignore` text, enforcing allowed rules and mandatory `# <reason>`."""
    grouped: dict[str, list[str]] = {}
    allowed_list = ", ".join(sorted(ALLOWED_RULES))
    for lineno, raw in enumerate(text.splitlines(), 1):
        stripped = raw.strip()
        if not stripped or stripped.startswith("#"):
            continue
        body, sep, reason = raw.partition("#")
        if not sep or not reason.strip():
            raise MedignoreError(f"{source}:{lineno}: missing '# <reason>' comment")
        rule_raw, colon, pat_raw = body.partition(":")
        if not colon:
            raise MedignoreError(f"{source}:{lineno}: expected '<rule>: <glob> # <reason>'")
        rule, pattern = rule_raw.strip(), pat_raw.strip()
        if rule not in ALLOWED_RULES:
            raise MedignoreError(
                f"{source}:{lineno}: disallowed rule {rule!r} (only {allowed_list} allowed)"
            )
        if not pattern or any(ch.isspace() for ch in pattern):
            raise MedignoreError(f"{source}:{lineno}: invalid glob pattern {pattern!r}")
        grouped.setdefault(rule, []).append(pattern)
    return {rule: tuple(pats) for rule, pats in grouped.items()}


@functools.lru_cache(maxsize=4)
def _load_file(path_str: str) -> dict[str, tuple[str, ...]]:
    """Read and parse a `.medignore` file with caching."""
    path = Path(path_str)
    return parse_text(path.read_text(encoding="utf-8"), source=str(path))


def load_rules(path: Path | str | None = None) -> dict[str, tuple[str, ...]]:
    """Load `.medignore` rules from `path` (or repo root `.medignore` when omitted)."""
    target = Path(path) if path is not None else DEFAULT_PATH
    if not target.exists():
        if path is not None:
            raise MedignoreError(f"{target}: file not found")
        return {}
    return _load_file(str(target.resolve()))


def is_ignored(
    rule: str,
    path: str,
    rules: Mapping[str, Sequence[str]] | None = None,
) -> bool:
    """Return True if `path` is ignored for hygiene `rule`."""
    if rule not in ALLOWED_RULES:
        allowed_list = ", ".join(sorted(ALLOWED_RULES))
        raise MedignoreError(f"disallowed rule {rule!r} (only {allowed_list} allowed)")
    active = load_rules() if rules is None else rules
    return any(matches_glob(path, pattern) for pattern in active.get(rule, ()))


def _assert_rejected(text: str, fragment: str) -> None:
    """Assert `parse_text(text)` raises `MedignoreError` containing `fragment`."""
    try:
        parse_text(text, source="test")
    except MedignoreError as exc:
        assert fragment in str(exc), f"expected {fragment!r} in {exc!r}"
        return
    raise AssertionError(f"expected MedignoreError({fragment!r}) for {text!r}")


def self_test() -> None:
    """Verify glob matching, normalization, rule allowlist, and reason enforcement."""
    assert matches_glob("medbrains/packages/react-to-gpui/a.ts", "medbrains/packages/react-to-gpui/**")
    assert matches_glob("medbrains/packages/react-to-gpui/a/b/c.ts", "medbrains/packages/react-to-gpui/**")
    assert not matches_glob("medbrains/packages/react-to-gpui-x/a.ts", "medbrains/packages/react-to-gpui/**")
    assert matches_glob("./medbrains/docs/desktop-parity-manifest.json", "medbrains/docs/desktop-parity-manifest.json")
    assert matches_glob("apps/desktop-native/src/generated/opd.rs", "medbrains/apps/desktop-native/src/generated/**")
    assert not matches_glob("medbrains/README.md", "README.md")
    assert matches_glob("medbrains/a/x.rs", "medbrains/a/*.rs")
    assert not matches_glob("medbrains/a/b/x.rs", "medbrains/a/*.rs")
    assert matches_glob("medbrains/a/b.rs", "medbrains/a/**/b.rs")
    assert matches_glob("medbrains/a/x/y/b.rs", "medbrains/a/**/b.rs")
    for bad_rule in ("secrets", "authz", "security", "*"):
        _assert_rejected(f"{bad_rule}: foo/** # nope\n", "disallowed rule")
    _assert_rejected("pr-size: foo/**\n", "missing '# <reason>'")
    _assert_rejected("pr-size: foo/** #   \n", "missing '# <reason>'")
    _assert_rejected("pr-size foo/** # no colon\n", "expected '<rule>: <glob> # <reason>'")
    parsed = parse_text("pr-size: medbrains/gen/** # generated\n")
    assert is_ignored("pr-size", "medbrains/gen/a/b.ts", rules=parsed)
    assert not is_ignored("rust-size", "medbrains/gen/a/b.ts", rules=parsed)
    try:
        is_ignored("security", "medbrains/gen/a.ts", rules=parsed)
    except MedignoreError:
        pass
    else:
        raise AssertionError("is_ignored must reject disallowed rules")
    print("medignore: self-test ok")


def main(argv: list[str] | None = None) -> int:
    """Run `--self-test` or `--check` against the repository `.medignore`."""
    args = sys.argv[1:] if argv is None else argv
    if args == ["--self-test"]:
        self_test()
        return 0
    if args == ["--check"]:
        if not DEFAULT_PATH.exists():
            print(f"::error title=medignore::{DEFAULT_PATH} not found", file=sys.stderr)
            return 1
        rules = load_rules(DEFAULT_PATH)
        count = sum(len(pats) for pats in rules.values())
        print(f"medignore: ok ({count} rule entries across {len(rules)} hygiene checks)")
        return 0
    print(__doc__, file=sys.stderr)
    return 2


if __name__ == "__main__":
    sys.exit(main())
