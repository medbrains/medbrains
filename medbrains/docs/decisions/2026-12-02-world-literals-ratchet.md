---
date: 2026-12-02
title: A ratchet refuses new India literals outside India adapters while the country-pack sweeps run
status: decided
area: ci
---

## What

`scripts/check_world_literals.py` (CI "Audit checks" and `make check-world-literals`) fails a
file that gains a `₹`, `+91`, `en-IN`/`hi-IN`, `Asia/Kolkata`/`+05:30`/IST offset constant, an
uppercase CGST/SGST/IGST/UTGST/GSTIN, a PIN-code regex, a bare `toLocaleString()` (TS) or a
`round_dp(2)` (Rust). It scans Rust, SQL, TS/TSX, Swift and Kotlin. Today's 957 sites in 477
files are counted per file and pattern in `scripts/world_literals.baseline.json`; a count only
falls, and `lower_baselines.py` lowers it after each merge. A genuine case says
`world-ok: <reason>` on the line or the line before.

Not scanned: tests, fixtures and generated files (by path), `#[cfg(test)]` bodies, comment
lines, the migrations archive and the oracle schema dump. Allow-listed, each with its reason in
the script: the ABDM, NHCX, UHI, IHIP, Nikshay and NRCeS adapters, ABHA/ABDM screens on web,
iOS and Android, and the three India GST files (`pos_gst.rs`, `gst_invoice_print.rs`,
`gst_invoice.rs`) until sweep S10 moves them into the India pack. Adding an allow-list entry
needs a decision file.

Applied migrations are scanned and baselined like any file: history is not edited, so their
counts cannot rise, and a new migration starts at zero.

## Why

Country packs (RFC-WORLD-READY, `country-packs-plan-final.md` §7) move these literals sweep by
sweep. Without a ratchet every new screen adds more while the sweeps run. Guards before sweeps.

## Rejected

- **The full §1.1 inventory as patterns** (`INR`, Aadhaar, ABHA, NABH, Schedule H, `19800`,
  `"hi"`, state names): too noisy today (clinical INR, a test date of birth `19800101`,
  greetings). Each gets its pattern with its sweep.
- **Snake-case GST identifiers** (`cgst_amount`): they are invoice columns, not literals; S10
  replaces them with per-line tax components.
- **A bare `\d{6}`**: it also matches OTPs.
- **A per-file total instead of per pattern**: the failure would not say which literal arrived,
  and one literal could be swapped for another.
