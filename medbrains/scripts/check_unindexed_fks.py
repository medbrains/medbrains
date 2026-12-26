#!/usr/bin/env python3
"""Refuse new database migrations that introduce unindexed foreign keys (#5971).

PostgreSQL does not automatically create an index on the referencing columns of
a FOREIGN KEY constraint. Without a supporting index whose leading columns cover
the FK columns (or `(tenant_id, <fk_cols>)` for tenant-scoped tables), deletes
on the parent table and joins on the child table fall back to sequential scans.

This check scans every migration numbered >= CUTOFF_MIGRATION (1546) and verifies
that every FOREIGN KEY or inline REFERENCES column is covered by an index or
PRIMARY KEY / UNIQUE constraint declared in the baseline schema or migrations.

Usage:
    python3 scripts/check_unindexed_fks.py --self-test
    python3 scripts/check_unindexed_fks.py
"""

from __future__ import annotations

import glob
import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
ORACLE = os.path.join(ROOT, "crates/medbrains-db/oracle/0001_baseline.sql")
MIGRATIONS_DIR = os.path.join(ROOT, "crates/medbrains-db-migrations/src/migrations")
CUTOFF_MIGRATION = 1546

CREATE_TABLE_RE = re.compile(
    r"CREATE\s+TABLE\s+(?:IF\s+NOT\s+EXISTS\s+)?(?:ONLY\s+)?(?:public\.)?([a-z0-9_]+)\s*\((.*?)\)\s*;",
    re.I | re.S,
)
ALTER_FK_RE = re.compile(
    r"ALTER\s+TABLE\s+(?:ONLY\s+)?(?:public\.)?([a-z0-9_]+)\s+ADD\s+(?:CONSTRAINT\s+[a-z0-9_]+\s+)?FOREIGN\s+KEY\s*\(([^)]+)\)\s+REFERENCES",
    re.I,
)
INLINE_FK_RE = re.compile(
    r"(?:^|,)\s*([a-z0-9_]+)\s+[a-z0-9_ ()]+?\bREFERENCES\s+(?:public\.)?[a-z0-9_]+",
    re.I,
)
TABLE_FK_RE = re.compile(
    r"FOREIGN\s+KEY\s*\(([^)]+)\)\s+REFERENCES",
    re.I,
)
CREATE_INDEX_RE = re.compile(
    r"CREATE\s+(?:UNIQUE\s+)?INDEX\s+(?:CONCURRENTLY\s+)?(?:IF\s+NOT\s+EXISTS\s+)?[a-z0-9_]+\s+ON\s+(?:ONLY\s+)?(?:public\.)?([a-z0-9_]+)(?:\s+USING\s+[a-z0-9_]+)?\s*\(([^)]+)\)",
    re.I,
)
ALTER_UNIQUE_RE = re.compile(
    r"ALTER\s+TABLE\s+(?:ONLY\s+)?(?:public\.)?([a-z0-9_]+)\s+ADD\s+(?:CONSTRAINT\s+[a-z0-9_]+\s+)?(?:UNIQUE|PRIMARY\s+KEY)\s*\(([^)]+)\)",
    re.I,
)
INLINE_UNIQUE_RE = re.compile(
    r"(?:PRIMARY\s+KEY|UNIQUE)\s*\(([^)]+)\)",
    re.I,
)


def _strip_sql_comments(sql: str) -> str:
    """Remove `-- ...` line comments so commented SQL is never matched."""
    return re.sub(r"--[^\n]*", "", sql)


def _norm_cols(raw: str) -> tuple[str, ...]:
    """Normalize a comma-separated SQL column list into lowercase identifiers."""
    cols = []
    for part in raw.split(","):
        tokens = part.strip().lower().split()
        if not tokens:
            continue
        col = tokens[0].strip('"')
        if col and "(" not in col:
            cols.append(col)
    return tuple(cols)


def extract_indexes(sql: str) -> dict[str, list[tuple[str, ...]]]:
    """Return mapping `table -> list of indexed column tuples` declared in `sql`."""
    cleaned = _strip_sql_comments(sql)
    by_table: dict[str, list[tuple[str, ...]]] = {}
    for tbl, cols in CREATE_INDEX_RE.findall(cleaned):
        by_table.setdefault(tbl.lower(), []).append(_norm_cols(cols))
    for tbl, cols in ALTER_UNIQUE_RE.findall(cleaned):
        by_table.setdefault(tbl.lower(), []).append(_norm_cols(cols))
    for tbl, body in CREATE_TABLE_RE.findall(cleaned):
        tbl_l = tbl.lower()
        for cols in INLINE_UNIQUE_RE.findall(body):
            by_table.setdefault(tbl_l, []).append(_norm_cols(cols))
        for item in body.split(","):
            m = re.match(r"^\s*([a-z0-9_]+)\s+.*\b(?:PRIMARY\s+KEY|UNIQUE)\b", item, re.I | re.S)
            if m and not re.match(r"^(?:PRIMARY|UNIQUE|CONSTRAINT|FOREIGN|CHECK)\b", m.group(1), re.I):
                by_table.setdefault(tbl_l, []).append((m.group(1).lower(),))
    return by_table


def extract_foreign_keys(sql: str) -> list[tuple[str, tuple[str, ...]]]:
    """Return list of `(table, fk_columns)` declared in `sql`."""
    cleaned = _strip_sql_comments(sql)
    found: list[tuple[str, tuple[str, ...]]] = []
    for tbl, cols in ALTER_FK_RE.findall(cleaned):
        norm = _norm_cols(cols)
        if norm:
            found.append((tbl.lower(), norm))
    for tbl, body in CREATE_TABLE_RE.findall(cleaned):
        tbl_l = tbl.lower()
        for cols in TABLE_FK_RE.findall(body):
            norm = _norm_cols(cols)
            if norm:
                found.append((tbl_l, norm))
        for item in body.split(","):
            m = re.match(
                r"^\s*([a-z0-9_]+)\s+[a-z0-9_ ()]+?\bREFERENCES\s+(?:public\.)?[a-z0-9_]+",
                item,
                re.I | re.S,
            )
            if m:
                col_l = m.group(1).lower()
                if col_l not in ("constraint", "foreign", "primary", "unique"):
                    found.append((tbl_l, (col_l,)))
    return found


def is_fk_indexed(fk_cols: tuple[str, ...], table_indexes: list[tuple[str, ...]]) -> bool:
    """True when an index's leading columns cover `fk_cols` (optionally after `tenant_id`)."""
    n = len(fk_cols)
    for idx in table_indexes:
        if idx[:n] == fk_cols:
            return True
        if idx and idx[0] == "tenant_id" and fk_cols[0] != "tenant_id" and idx[1 : 1 + n] == fk_cols:
            return True
    return False


def find_unindexed_fks(
    all_sql_sources: list[str],
    checked_migrations: list[tuple[str, str]],
) -> list[str]:
    """Return human-readable violation lines for any unindexed FK in `checked_migrations`."""
    indexes: dict[str, list[tuple[str, ...]]] = {}
    for src in all_sql_sources:
        for tbl, cols_list in extract_indexes(src).items():
            indexes.setdefault(tbl, []).extend(cols_list)

    violations: list[str] = []
    for filename, sql in checked_migrations:
        for tbl, fk_cols in extract_foreign_keys(sql):
            if not is_fk_indexed(fk_cols, indexes.get(tbl, [])):
                cols_str = ", ".join(fk_cols)
                violations.append(
                    f"{filename}: unindexed FK {tbl}({cols_str}) — add a supporting index in the same PR"
                )
    return violations


def migration_number(path: str) -> int:
    """Parse the leading integer prefix from a migration filename."""
    m = re.match(r"^(\d+)_", os.path.basename(path))
    return int(m.group(1)) if m else 0


def self_test() -> None:
    """Verify detection of unindexed FKs and acceptance of direct or tenant-prefixed indexes."""
    base = "CREATE TABLE public.orders (id uuid PRIMARY KEY, tenant_id uuid NOT NULL);"
    bad_mig = "ALTER TABLE public.orders ADD CONSTRAINT fk_p FOREIGN KEY (patient_id) REFERENCES public.patients(id);"
    assert len(find_unindexed_fks([base, bad_mig], [("1550_bad.sql", bad_mig)])) == 1

    direct_idx = bad_mig + "\nCREATE INDEX idx_orders_patient ON public.orders (patient_id);"
    assert find_unindexed_fks([base, direct_idx], [("1550_ok.sql", direct_idx)]) == []

    tenant_idx = bad_mig + "\nCREATE INDEX idx_orders_tp ON public.orders (tenant_id, patient_id);"
    assert find_unindexed_fks([base, tenant_idx], [("1550_ok2.sql", tenant_idx)]) == []

    inline_bad = "CREATE TABLE public.items (id uuid PRIMARY KEY, order_id uuid REFERENCES public.orders(id));"
    assert len(find_unindexed_fks([inline_bad], [("1551_bad.sql", inline_bad)])) == 1

    print("check_unindexed_fks self-test: ok")


def main() -> int:
    """Entry point: run `--self-test` or check all migrations >= CUTOFF_MIGRATION."""
    if "--self-test" in sys.argv:
        self_test()
        return 0

    all_sources = [open(ORACLE, encoding="utf-8").read()]
    checked: list[tuple[str, str]] = []
    for path in sorted(glob.glob(os.path.join(MIGRATIONS_DIR, "*.sql"))):
        sql = open(path, encoding="utf-8").read()
        all_sources.append(sql)
        if migration_number(path) >= CUTOFF_MIGRATION:
            checked.append((os.path.basename(path), sql))

    violations = find_unindexed_fks(all_sources, checked)
    if violations:
        for line in violations:
            print(f"::error title=Unindexed foreign key::{line}", file=sys.stderr)
        return 1

    print(f"check-unindexed-fks: ok ({len(checked)} migration(s) >= {CUTOFF_MIGRATION} checked)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
