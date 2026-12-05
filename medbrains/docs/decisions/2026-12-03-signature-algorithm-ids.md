---
date: 2026-12-03
title: Every signature carries an algorithm id, checked by one aws-lc-rs provider that refuses unknown ids
status: decided
area: security
---

## What

`medbrains_core::signature` (re-exported by the kernel): a `Signature` is bytes plus a
`SignatureAlg` (`ed25519`, `ml-dsa-65`, `mldsa65-ed25519-sha512`) and `verify` dispatches on it;
an unknown id, or one this build cannot check, is "not valid". Ed25519 and ML-DSA-65 (FIPS 204,
pure, empty context) run on aws-lc-rs 1.18.2, already locked via rustls, where ML-DSA is stable
API. KATs: RFC 8032, NIST ACVP keyGen/sigVer, RFC 10073 Appendix E. PQC plan P5, refs #6289.

## Why

`signed_records` cannot say which algorithm made a row. Owner, 2026-12-03: aws-lc-rs as the one
library (FIPS-validated; RustCrypto `ml-dsa` had the RUSTSEC-2025-0144 timing leak), RFC 10073 for
the hybrid. The composite id is declared and refused: RFC 10073 signs the ML-DSA half with
`mldsa_ctx = Label`, and aws-lc-rs 1.18.2/1.19.0 expose only the empty context. A composite on the
empty context would not be RFC 10073 and would fail its vectors. Owner decision pending.

## Rejected

- **Extending `JwtSigner`**: async, JWT-shaped (`kid`, header `alg`), with a KMS backend.
- **RustCrypto `ml-dsa` or libcrux for the context**: a second library; unaudited or pre-0.1.
- **Calling aws-lc-sys for the context**: needs `unsafe`, forbidden workspace-wide.
