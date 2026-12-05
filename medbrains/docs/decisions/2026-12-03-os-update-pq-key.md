---
date: 2026-12-03
title: OS updates get ML-DSA-65 roots beside Ed25519, as separate signature lines under an AND policy
status: proposed
area: security
---

## What

Design in `docs/security/OS-UPDATE-PQ-KEY.md`. Three ML-DSA-65 roots (`pq-root-a/b/c`) are made by
the owner at an offline ceremony and enrolled by an Ed25519-signed release. Boxes then check one
signature line per key with the algorithm of that key, and a per-algorithm `policy` (two of three of
each) becomes required one release later. A bad line from a trusted key refuses the bundle.
Refs #6289 (PQC plan P3a).

## Why

A box trusts only keys in its own image, so the post-quantum key must arrive in an update signed by
today's key while Ed25519 is still sound; after a quantum break that enrolment could be forged too.
Separate lines under an AND policy give the hybrid property with the `manifest.sig` format the
updater already reads, and need no ML-DSA context string, which aws-lc-rs does not expose yet.

## Rejected

- **RFC 10073 composite for updates**: needs the ML-DSA context aws-lc-rs lacks; adds nothing here.
- **ML-DSA-87 or SLH-DSA**: owner chose ML-DSA-65; SLH-DSA stays the fallback if lattices fall.
- **LMS/XMSS**: stateful; reusing a state by hand breaks the key.
- **Reusing the `threshold` file for the policy**: an old updater would read a new format as "1".
