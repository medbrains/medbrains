---
date: 2026-12-15
title: "Failure: Desktop release reusable workflow must inherit secrets to read release environment keys"
status: decided
area: ci-cd
---

## What

Add `secrets: inherit` to the `desktop` reusable workflow call in `.github/workflows/release.yml` so `.github/workflows/desktop.yml` receives the `release` environment's `TAURI_SIGNING_PRIVATE_KEY` (and optional OS signing secrets) on `v*` tag builds.

## Why

In GitHub Actions, a reusable workflow job with `environment: release` still sees empty strings for all `${{ secrets.* }}` references unless the caller passes `secrets: inherit`. Although `TAURI_SIGNING_PRIVATE_KEY` and `TAURI_SIGNING_PRIVATE_KEY_PASSWORD` were configured in the `release` environment and `v3.36.1` deployed to `release`, the Windows build logged `TAURI_SIGNING_PRIVATE_KEY is not set: building without updater artifacts or latest.json` and skipped generating `.sig` files and `latest.json`. Manual `workflow_dispatch` runs still pass an empty `release-id`, keeping `desktop.yml` outside the `release` environment and unsigned.

## Rejected

- Moving `TAURI_SIGNING_PRIVATE_KEY` to repository-level secrets and mapping it explicitly: weakens the `v*` tag deployment-branch protection enforced by the `release` environment.
- Inlining `desktop.yml` into `release.yml`: duplicates the standalone `workflow_dispatch` desktop build workflow and bloats `release.yml`.
