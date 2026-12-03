---
date: 2026-12-03
title: The PostgreSQL and SMTP clients use rustls on aws-lc-rs, not ring
status: decided
area: security
---

## What

PQC plan slice 1.3, refs #6289. sqlx's TLS feature is `tls-rustls-aws-lc-rs` (was `tls-rustls`,
which means ring) and lettre's is `tokio1-rustls` + `aws-lc-rs` + `webpki-roots` (was
`tokio1-rustls-tls`, which bundles ring). Same roots (webpki), same verification, one provider
for every rustls client we build. `Cargo.lock` does not change.

## Why

ring has no ML-KEM, so these clients could never offer X25519MLKEM768. With aws-lc-rs they offer it
first; the far side decides. PostgreSQL 17 cannot negotiate the hybrid (18 built on OpenSSL 3.5
can, with `ssl_groups`), so the database link stays classical until the server moves; on one box
it is loopback and carries no TLS at all. SMTP servers that support the hybrid get it now.

## Rejected

- `tls-rustls-ring-native-roots` or keeping ring: no post-quantum group at all.
- Native TLS (OpenSSL) for sqlx: a second TLS stack to patch, against aws-lc-rs as the single
  crypto library.
