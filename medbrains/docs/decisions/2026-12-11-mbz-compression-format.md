---
date: 2026-12-11
title: Introduce MedBrains .mbz pure-Rust Tokio compression foundation
status: decided
area: storage
---

## What

Add `crates/medbrains-mbz`, a pure `#![forbid(unsafe_code)]` Rust crate providing the
`.mbz` (`MBZ\x01`) foundation: length-limited 12-bit canonical Huffman entropy coding,
anti-bomb decode limits, and `tokio::task::spawn_blocking` async helpers with zero external
C compression libraries and zero new third-party dependencies.

## Why

Subsequent PRs layer 3D-MED medical volume prediction, DICOM ISO-14495-1 bounded
near-lossless coding, per-chunk `AES-256-GCM` AEAD, and SHA-256 Merkle integrity onto this
pure-Rust entropy foundation without introducing unsafe FFI or C codec CVEs.

## Rejected

- Wrapping C codecs (`libjxl`, `openjph`, `zstd`) in the core `.mbz` crate.
