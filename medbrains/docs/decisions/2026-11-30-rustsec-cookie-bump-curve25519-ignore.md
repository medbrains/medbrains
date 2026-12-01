---
date: 2026-11-30
title: Take cookie 0.18.3; ignore the curve25519-dalek AVX-512 advisory until 5.1.0 clears the cooldown
status: decided
area: supply-chain
---

## What

- RUSTSEC-2026-0594 (`cookie` 0.18.2, private-cookie nonce reuse after `fork`): `Cargo.lock`
  moves to 0.18.3, the patched release (published 2026-11-23, past the 7-day cooldown).
- RUSTSEC-2026-0620 (`curve25519-dalek` 5.0.0, AVX-512 backend scalar-multiplication bug): an
  ignore in `deny.toml` that expires 2026-12-14. Bump to 5.1.0 once it is 7 days old (2026-12-06).

## Why

The cookie fix exists and is old enough, so it is taken. Our builds never enable cookie's
`private` feature, so `PrivateJar` was not even compiled; the bump is hygiene, not an incident.

curve25519-dalek 5.1.0 was published 2026-11-29, one day old. The bug sits only in the AVX-512
backend, which 5.0.0's `build.rs` selects only when `curve25519_dalek_backend="avx512"` is set or
the target enables `avx512ifma` and `avx512vl` at compile time. Nothing in the repo or CI sets a
backend cfg, `target-cpu` or `target-feature`, so every build uses the serial or simd (AVX2)
backend, which the advisory says are correct. Ed25519 signatures and X25519 keys are unaffected.

## Rejected

- A cooldown exception for curve25519-dalek 5.1.0: a one-day-old minor release of the crate that
  signs everything, to fix a code path we never compile. Waiting a week costs nothing.
- Ignoring the cookie advisory: a patched, aged release exists.
