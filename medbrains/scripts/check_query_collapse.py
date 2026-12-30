#!/usr/bin/env python3
"""A database read must not have its error collapsed into an empty result.

    python3 scripts/check_query_collapse.py

Sibling of `check_authz_collapse.py`, and the same mistake one layer down.
That one stops an authorization *fault* from answering like a refusal; this
one stops a database *fault* from answering like an absence:

    .fetch_all(&mut *tx).await.unwrap_or_default()

reads as "no rows", and every caller then presents it as a fact about the
world. What that looked like in practice:

    bedside tablet   -> "no medications due", "no vitals recorded", at the bed
    discharge        -> a total bill of 0, shown to the patient being discharged
    death certificate-> the "other significant conditions" section printed blank
    NABH/NMC report  -> a compliance section printed empty, which reads as a
                        finding rather than as a database that was unreachable

None of those are empty results. They are statements made by a system that
has just lost the ability to know anything, in the one format that cannot be
distinguished from a real answer.

`?` is almost always the fix — 27 of the 28 sites found sat in a function
already returning `Result`, so propagating cost nothing but the character.

A site that genuinely should degrade goes in ACCEPTED below with its reason.
The bar: empty must be a *true* answer for that caller, not merely a safe one.
"""

from __future__ import annotations

import os
import re
import sys

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
CRATES = os.path.join(ROOT, "crates")

# `unwrap_or_default()` was the only shape this caught for its first two weeks,
# which left seventeen sites invisible — `.unwrap_or(0)` on a `COUNT`, and
# `.unwrap_or(None)` on a lookup. A zero from a count is arguably worse than an
# empty list: a list can be read as "nothing yet", but a compliance report that
# says 0 infections is making a claim.
COLLAPSE = re.compile(
    r"\.fetch_(?:all|optional|one)\([^)]*\)\s*\n\s*\.await\s*\n\s*"
    r"\.unwrap_or(?:_default\(\)|\(\s*(?:None|false|0|Decimal::ZERO)\s*\))"
)

# The same collapse spelt as control flow: `if let Ok(rows) = sqlx::query..
# .fetch_all(..).await { .. }` drops the error and carries on as if the read
# had found nothing. The pending sign-offs list did this on every branch, so a
# failed read showed a doctor "nothing to sign" (#6009). `\blet Ok(` covers
# `if let`, `while let` and `let .. else`. `[^;{]*?` keeps the match inside
# one statement and stops it at a block, so an `if let Ok(..)` on something
# else, with a query in its body, is not mistaken for one.
IF_LET_OK = re.compile(
    r"\blet Ok\([^;{]*?\.fetch_(?:all|optional|one)\([^;{]*?\)\s*\.await\s*(?:else\s*)?\{"
)

# `.fetch_*(..).await.ok()` (single-line or split across lines) turns a
# database error into `None`, which callers then `.flatten().unwrap_or*(..)`
# as if no row existed (#6015). `_FETCH_ARGS` allows up to two levels of nested
# parens inside the executor argument (e.g. `tenant_conn(..).await?`) without
# crossing the closing `)` of `.fetch_*(..)` into a later non-query `.ok()`.
_FETCH_ARGS = r"(?:[^();{]|\((?:[^();{]|\([^();{]*\))*\))*"
AWAIT_OK = re.compile(
    rf"\.fetch_(?:all|optional|one)\({_FETCH_ARGS}\)\s*\.await\s*\.ok\(\)"
)

# Reviewed and deliberately left degrading, with the reason.
#
# All five are the demo simulator and the push-notification worker: developer
# tooling and a background task, neither of which renders a clinical document
# or answers a clinician. `send_push` additionally sits in a function that
# returns nothing, so it has no error to propagate.
ACCEPTED: dict[str, str] = {
    "crates/medbrains-server/src/routes/admin_simulator.rs::preview":
        "simulator preview — developer tooling, not a clinical read",
    "crates/medbrains-server/src/services/notification_listener.rs::send_push":
        "background worker; the function returns no Result to propagate into",
    "crates/medbrains-server/src/services/simulator/mod.rs::run":
        "demo data generator — degrading produces a thinner simulation, not a claim",
    "crates/medbrains-server/src/services/simulator/mod.rs::pick_lab_tests":
        "demo data generator — as above",
    "crates/medbrains-server/src/services/simulator/mod.rs::pick_modalities":
        "demo data generator — as above",
    # The module-entitlement gate fails open ON PURPOSE and says so in its own
    # docstring: an absent `module_config` row means enabled, so a transient
    # database fault never takes a live clinical module offline. A licensing
    # gate erring towards "the hospital keeps working" is a business risk, not
    # a safety one — the opposite trade to a clinical read, and the right one.
    "crates/medbrains-server-core/src/middleware/entitlement.rs::require_module_enabled":
        "licensing gate; documented fail-open so a fault cannot black out a live module",
    # Drives the read-only/maintenance banner. Unknown means normal operation.
    "crates/medbrains-server-core/src/middleware/system_state.rs::fetch_mode":
        "system-mode probe; returns no Result, and unknown means normal operation",
    # Background push to the TV queue boards, and the demo pacer. Neither
    # answers a clinician and neither has a Result to propagate into.
    "crates/medbrains-tv/src/lib.rs::broadcast_queue_update":
        "background board broadcast; no Result to propagate",
    "crates/medbrains-server/src/services/simulator/pacer.rs::produced_today":
        "demo pacer; developer tooling, not a clinical read",
    # The mirror image of the entitlement gate above, and deliberately so — its
    # own doc comment argues the case. This one faces the PATIENT, where the
    # failure directions are not symmetric: showing a companion feature the
    # hospital never bought is harder to withdraw than one that was briefly
    # missing, so a missing row, an unreadable status and a database error all
    # resolve to `false`. It gates a wellness add-on, not a clinical read.
    "crates/medbrains-server/src/routes/portal.rs::portal_entitlements":
        "patient-facing entitlement; documented fail-CLOSED for a non-clinical add-on",
    # Non-clinical fallback lookups that return Option / Value (no Result) and
    # intentionally degrade when DB config or pace data is absent or unreachable.
    "crates/medbrains-infra-utils/src/dlt.rs::lookup_template_for_send":
        "SMS DLT template helper returning Option; callers fall back when no template is available",
    "crates/medbrains-outbox/src/handlers/email_stub.rs::load_email_config":
        "outbox email provider config returning Value; falls back to SecretResolver/env keys",
    "crates/medbrains-server/src/routes/ws.rs::tenant_of_scope":
        "unauthenticated queue TV socket scope lookup; fail-closed None refuses the socket",
    "crates/medbrains-tv/src/lib.rs::estimate_wait_minutes":
        "TV wait-time heuristic returning Option; falls back to default minutes-per-patient pace",
}

# `[^{]*` so the captured text includes the RETURN TYPE. Without it the match
# stopped at the name, `"Result" in signature` was always false, and every
# site was reported as "fn returns no Result" — including handlers that
# plainly return one, which would talk a reader out of the `?` that fixes it.
FN = re.compile(r"(?:pub )?(?:async )?fn (\w+)[^{]*")


def offenders() -> list[tuple[str, int, str, bool]]:
    found: list[tuple[str, int, str, bool]] = []
    for dirpath, dirs, files in os.walk(CRATES):
        dirs[:] = [d for d in dirs if d != "target"]
        for name in files:
            if not name.endswith(".rs"):
                continue
            path = os.path.join(dirpath, name)
            rel = os.path.relpath(path, ROOT)
            try:
                text = open(path, encoding="utf-8", errors="replace").read()
            except OSError:
                continue
            fns = [(m.start(), m.group(0), m.group(1)) for m in FN.finditer(text)]
            for match in [
                *COLLAPSE.finditer(text),
                *IF_LET_OK.finditer(text),
                *AWAIT_OK.finditer(text),
            ]:
                prior = [f for f in fns if f[0] < match.start()]
                signature, handler = (prior[-1][1], prior[-1][2]) if prior else ("", "?")
                if f"{rel}::{handler}" in ACCEPTED:
                    continue
                line = text[: match.start()].count("\n") + 1
                found.append((rel, line, handler, "Result" in signature))
    return found


def self_test() -> None:
    """Fail if the control-flow pattern stops telling a dropped read from a guarded one."""
    q = 'sqlx::query_as!(Row, "SELECT 1", t).fetch_all(&mut *tx).await'
    assert IF_LET_OK.search(f"if let Ok(rows) = {q} {{ out.extend(rows); }}")
    assert IF_LET_OK.search(f"while let Ok(row) = {q} {{ n += 1; }}")
    assert IF_LET_OK.search(f"let Ok(rows) = {q} else {{ return Ok(vec![]); }};")
    assert IF_LET_OK.search(f"if let Ok(rows) =\n    {q}\n{{")
    # A guard on something else, whose body branches on a read: the `{` ends it.
    assert not IF_LET_OK.search(f"if let Ok(id) = Uuid::parse_str(s) {{ for r in {q}? {{ }} }}")
    assert not IF_LET_OK.search(f"if let Ok(id) = parse(s) {{ if let Some(r) = {q} {{ }} }}")
    # A lock guard whose body matches on a read: the `{` ends the condition.
    assert not IF_LET_OK.search(f"if let Ok(map) = cache.lock() {{ match {q} {{ Ok(r) => r }} }}")
    assert not IF_LET_OK.search(f"let rows = {q}?;")

    # `.fetch_*(..).await.ok()` single-line, line-split, and nested-paren forms (#6015).
    assert AWAIT_OK.search(f"let r = {q}.ok();")
    assert AWAIT_OK.search('let r = sqlx::query!("SELECT 1").fetch_one(&mut *tx).await.ok();')
    assert AWAIT_OK.search(
        'let r = sqlx::query!("SELECT 1")\n    .fetch_optional(&mut *conn)\n    .await\n    .ok()\n    .flatten();'
    )
    assert AWAIT_OK.search(
        'let r = sqlx::query_scalar::<_, String>("SELECT name FROM departments WHERE id = $1")\n'
        '    .fetch_optional(&mut *tenant_conn(&state.db, &id).await?)\n'
        '    .await\n'
        '    .ok();'
    )
    # Non-query `.ok()` and properly propagated `.await?` must NOT match.
    assert not AWAIT_OK.search("let base = secrets.get(API_BASE_OVERRIDE).await.ok();")
    assert not AWAIT_OK.search("let id = Uuid::parse_str(s).ok();")
    assert not AWAIT_OK.search(f"let row = {q}?;\nlet n = parse(&row).ok();")
    assert not AWAIT_OK.search(
        'foo(sqlx::query!("SELECT 1").fetch_optional(&mut *tx).await?, bar().await.ok());'
    )
    assert not AWAIT_OK.search(f"let rows = {q}?;")


def main() -> int:
    if "--self-test" in sys.argv:
        self_test()
        print("✓ check_query_collapse self-test")
        return 0
    found = offenders()
    if not found:
        print(
            "✓ no database read collapses its error "
            f"({len(ACCEPTED)} reviewed exception(s))"
        )
        return 0

    print(f"{len(found)} database read(s) collapse an error into an empty result:\n")
    for rel, line, handler, returns_result in found:
        print(f"   {rel}:{line}")
        print(f"      {handler}{'' if returns_result else '   (fn returns no Result)'}")
    print(
        "\nUse `?`. The enclosing function almost always returns `Result` already —\n"
        "if it does not, that is the thing to change, because the alternative is a\n"
        "clinical surface presenting a database outage as an empty chart.\n"
        "If a site genuinely should degrade, add it to ACCEPTED in this script with\n"
        "the reason — and the bar is that empty is a TRUE answer for that caller,\n"
        "not merely a safe-looking one."
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
