---
date: 2026-12-03
title: Move to post-quantum crypto in risk order, hybrid with classical, behind algorithm ids
status: decided
area: security
---

## What

The post-quantum migration follows `docs/security/PQC-MIGRATION-PLAN.md` (Jira MB-246, refs
#6289), in this order:

1. **Confidentiality first.** Every TLS endpoint we run, reverse proxies included, offers and
   prefers hybrid X25519MLKEM768 and keeps classical groups only as the fallback. The first slice
   is a live probe of the Pingora front and a static check (`check-pq-tls`) so a non-PQ endpoint
   or a `ring` TLS provider cannot come back. Backups already seal to hybrid `age -pq` keys; a later
   release refuses classic backup keys.
2. **Long-lived signatures next.** OS update bundles and signed clinical records gain an ML-DSA
   signature beside Ed25519 (hybrid), with an algorithm id on every signature. The ML-DSA update
   key is enrolled by an update signed with today's Ed25519 key, while that key is still sound.
3. **Short-lived tokens last.** JWTs, offline grants and binding tokens move when JOSE ML-DSA
   (RFC 9964) reaches our libraries.
4. **One provider.** `medbrains-crypto` owns every suite; bricks stop importing signature crates
   directly. What we cannot change (ABDM, NHCX, payment providers, app stores, UEFI) stays
   byte-compatible and is wrapped by hybrid TLS and our own signatures where we publish files.

Existing signatures, tokens and backups keep verifying and opening exactly as today.

## Why

Patient records must stay private for decades, and medico-legal signatures must stay provable
as long. Traffic and backups recorded today can be opened once a large quantum computer exists
("harvest now, decrypt later"), and signatures can be forged under any old Ed25519 key. NIST IR
8547 (final 2026-10-27) deprecates RSA, ECDSA, EdDSA and ECDH after 2030 and disallows them after
2035. The owner asked on 2026-12-03 to move to quantum-safe crypto everywhere, reverse proxy
included. Hybrid keeps us safe while either half holds: ML-KEM/ML-DSA against a quantum computer,
X25519/Ed25519 against a flaw in the young post-quantum algorithms or their code.

## Rejected

- **Pure post-quantum (ML-KEM or ML-DSA alone):** one cryptanalytic or implementation flaw would
  open everything; clients that offer only pure ML-KEM are rare.
- **Signatures first:** forging needs a quantum computer at signing-check time, while recorded
  traffic is already being harvested; confidentiality is the older debt.
- **Re-signing every old record now:** large and touches legal records; countersigning old
  medico-legal rows is an owner decision in the plan, not a default.
- **RustCrypto `ml-dsa` as the production library:** its README says it has never been
  independently audited; aws-lc-rs is already in the build and FIPS-validated as a module.
- **LMS/XMSS for update signing:** stateful; reusing a state breaks the key, which is risky for
  keys an owner handles by hand. Kept as an option for the owner.
- **Waiting for upstream (Sigstore, minisign, TUF):** no stable post-quantum support today; we add
  our own ML-DSA signature on `SHA256SUMS` instead.
