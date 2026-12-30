---
date: 2026-12-13
title: "MBZ v1 container framing, per-chunk AEAD, and count-bound Merkle root"
status: decided
area: storage-compression
---

## What
`.mbz` v1 (`MBZ\x01`) uses a 64-byte header, contiguous O(1) 16-byte chunk index (zero reserved bytes), per-chunk `aws-lc-rs` `AES-256-GCM` (`[12B nonce || ct || 16B tag]`) with AAD binding `(chunk_aad, depth, num_chunks, chunk_slices, merkle_root)`, a count-bound SHA-256 Merkle root (`0x00`/`0x01`/`0x02`), 128 MiB/chunk and 65,536-chunk budgets, and a detached metadata trailer. Plaintext archives (`sec = None`) carry unkeyed Merkle integrity only and are rejected when a decryption key is supplied.

## Why
Enables O(1) PACS random-access slice seek, blocks cross-tenant/cross-study replay and chunk swaps, lets RWE de-identification (`replace_metadata`) strip PHI without recompressing voxels, and caps untrusted decode RAM.

## Rejected
Monolithic stream encryption (breaks O(1) seek), hashing PHI inside the voxel Merkle tree (breaks zero-recompression de-id), and odd-leaf Merkle duplication (list-extension collisions).
