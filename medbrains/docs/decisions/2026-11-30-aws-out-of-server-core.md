---
date: 2026-11-30
title: The AWS S3 SDK lives in medbrains-s3, not in server-core
status: decided
area: server
---
## What

`medbrains-server-core` no longer depends on `aws-sdk-s3` or `aws-config`. It keeps the `s3_presign::S3Presign` trait (presign upload, presign download, download object), `make_key` and `S3PresignError`; `AppState.s3` is `Option<Arc<dyn S3Presign>>`. The AWS client, `S3PresignClient`, moved unchanged into a new crate, `medbrains-s3` (class `base`), and only `medbrains-server` depends on it: `main.rs` builds it from config at boot, exactly as before. Step 1 of the "lean server-core" plan, refs #6289.

## Why

About 125 of the workspace's crates depend on server-core, and every one of them compiled and linked the S3 SDK, though only file uploads, the GRN bill scan, NHCX claim picks, ABDM bundle files and document ingestion use the bucket, and they all reach it through `AppState`. After the move, 2 workspace crates reach `aws-sdk-s3` instead of 126. A trait is the smallest cut that keeps every call site and every response identical: the callers' code does not change, only the type behind the field.

## Rejected

The uploads brick building its own client from config: four other crates read the same bucket through `AppState`, so each would need its own client or a dependency on uploads. Putting the client in `medbrains-upload`: that crate is a route brick on `medbrains-db`, and the next adapter (a local or MinIO store) should not have to depend on upload routes. A type-erased `Arc<dyn Any>` field: every caller would downcast, and a wrong cast fails at run time instead of at compile time.
