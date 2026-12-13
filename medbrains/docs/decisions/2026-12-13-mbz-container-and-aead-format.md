---
date: 2026-12-13
title: "MBZ v1 container framing, per-chunk AEAD, and count-bound Merkle root"
status: decided
area: storage-compression
---

## What
`.mbz` v1 (`MBZ\x01`) uses a 64-byte header, O(1) 16-byte chunk index, per-chunk `aws-lc-rs` `AES-256-GCM` (`[12B nonce || ct || 16B tag]`) with length-prefixed `(magic, tenant_id, study_id, chunk_idx, max_error, w, h)` AAD, a domain-separated count-bound SHA-256 Merkle root (`0x00`/`0x01`/`0x02`), 128 MiB/chunk and 65,536-chunk budgets, and a length-prefixed detached metadata trailer.

## Why
Enables O(1) PACS random-access slice seek, blocks cross-tenant/cross-study replay and chunk swaps, lets RWE de-identification (`replace_metadata`) strip PHI without recompressing voxels, and caps untrusted decode RAM.

## Rejected
Monolithic stream encryption (breaks O(1) seek), hashing PHI inside the voxel Merkle tree (breaks zero-recompression de-id), and odd-leaf Merkle duplication (list-extension collisions).
