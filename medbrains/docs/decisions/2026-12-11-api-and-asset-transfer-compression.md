---
date: 2026-12-11
title: Reduce API and static asset transfer costs with inbound decompression, weak-ETag 304, and static precompression
status: decided
area: performance
---

## What

1. Enable `tower-http` `RequestDecompressionLayer` (`zstd`, `br`, `gzip`) in `medbrains-server`
   so Edge/Mobile/bulk clinical uploads arrive compressed.
2. Add `etag_304` middleware in `medbrains-server-core` to emit RFC 9110 weak ETags on bounded
   (`<= 4 MiB`) `GET /api/*` JSON responses and answer `304 Not Modified` with a 0-byte body on
   unchanged master catalogs and clinical lists.
3. Enable `.precompressed_zstd()` on `ServeDir`/`ServeFile` and precompress `dist/help/` and
   `dist/locales/` (`.br`/`.gz`) during the Vite build.

## Why

`medbrains-server` previously compressed only outbound HTTP responses and skipped precompression
for `dist/help` (`7.6 MB`, including `1.35 MB search-index.json`) and `dist/locales` (`716 KB`),
while repeat catalog GETs re-sent full bodies and inbound sync uploads arrived uncompressed.
Together these cut API and static egress with zero new third-party dependencies.

## Rejected

- Caching responses in-memory on the server: risks cross-tenant leakage; per-request weak-ETag
  revalidation runs after auth/authz and never shares state across requests.
