---
date: 2026-12-03
title: signed_records stores each signature's algorithm, and the verify page says it in words
status: decided
area: security
---

## What

Migration 1510 adds `signed_records.signature_alg text NOT NULL DEFAULT 'ed25519'` with a CHECK on
the three ids `medbrains_core::signature` knows. The sign endpoint writes it; both verify paths (the
in-app check and the public QR page) rebuild the signature from it and verify through the kernel
provider, so an id the server does not know never verifies. The public page shows "Signed with:
Ed25519", or "Not recognised". PQC plan P3b, refs #6289.

## Why

A post-quantum signature will sit beside today's Ed25519 rows, and a verifier must know which check
to run; a reader in court should see which kind of signature they hold. Every existing row is
Ed25519, so a constant default backfills them without rewriting the table.

## Rejected

- **Dropping the default after the backfill**: a writer that forgets the column would fail at
  insert, but three test fixtures insert without it, and a wrong id already fails closed at verify.
- **A Postgres enum**: adding an id later is a type change; text plus CHECK is one constraint swap.
- **Keeping ed25519-dalek on the verify path**: two verifiers for one algorithm; a test proves
  aws-lc-rs accepts what dalek signed.
