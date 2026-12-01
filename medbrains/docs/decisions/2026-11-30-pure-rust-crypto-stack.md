---
date: 2026-11-30
title: OpenSSL leaves the domain bricks by feature gate; aws-lc-rs stays the one rustls provider
status: decided
area: bricks
---

## What

`medbrains-crypto` gets a default-on `openssl` feature that owns `openssl`, `josekit` and
`jsonwebtoken` and the modules built on them (`abha`, `fidelius`, `jwe`, `jws`, `keys`). With it
off the crate is `aead` + `beckn`, which are RustCrypto only. `medbrains-outbox` depends on it
with `default-features = false` and puts `handlers::nhcx` (the only outbox code that calls
`jwe::encrypt_hcx`) behind its own `nhcx` feature, which `medbrains-server` and
`medbrains-nhcx-callback` turn on. `medbrains-server-core` declared `medbrains-crypto` and never
used it; the line is gone.

Result: workspace members whose normal/build graph builds `openssl-sys` drop from 129 of 164
to 10 (the server, its NHCX/ABDM/identity crates and the fake gateway). No cryptographic code
changed: the same functions, on the same library, still compile into the server, so every
stored ciphertext, token, signature and wire format is untouched.

## Why

The owner's goal is short builds and light bricks. `openssl-sys` (vendored) is a 43-51 s C
build, and every domain crate paid it because the outbox queue sat on the crate that also does
NHCX JWE. A brick that only queues a row has no business compiling RSA-OAEP.

## Rejected

- Rewriting `medbrains-crypto` on RustCrypto. Fidelius is ECDH on Curve25519 in Weierstrass
  form through an OpenSSL custom group: no RustCrypto crate has it, and hand-written curve
  arithmetic in security code is the wrong trade. RSA-OAEP decrypt on the `rsa` crate carries
  the unfixed Marvin timing advisory (RUSTSEC-2023-0071). Gating gives the build win with no
  byte-compatibility risk.
- Moving rustls to `ring` everywhere to drop `aws-lc-sys` (24-33 s). reqwest 0.13 has no ring
  feature: `rustls-no-provider` panics at `Client` construction unless a process provider was
  installed, and 129 files build clients. ring also has no ML-KEM, so outbound HTTPS would lose
  the X25519MLKEM768 key exchange that aws-lc-rs negotiates today (see
  `2026-11-28-front-tls-post-quantum-key-exchange.md`). aws-lc-rs stays the single provider;
  jsonwebtoken and the AWS SDK stay on it too, since moving them alone saves nothing.
- Also gating `medbrains-identity`, `medbrains-oauth`, `medbrains-sso-login`: only the server
  depends on them and the server needs OpenSSL, so no build gets shorter.
