---
date: 2026-12-14
title: Introduce scoped `.medignore` allowlist for hygiene/size checks only
status: decided
area: ci
---

## What

Add a root `.medignore` file and `medbrains/scripts/medignore.py` parser wired into `check_pr_size.py`, `check_rust_size.py`, `check_web_size.py`, and `check_docs_on_new_functions.py`. Entries use `<rule>: <glob>  # <reason>`, require a non-empty reason comment, and are restricted to `ALLOWED_RULES = {"pr-size", "rust-size", "web-size", "docs-new-fn"}`. In `check_pr_size.py`, `.medignore` is disabled whenever `Risk class: safety` is set.

## Why

Generated GPUI screen views and conversion tables (such as `react-to-gpui` and `desktop-parity-manifest.json`) legitimately exceed hand-written size limits without weakening review quality on clinical or core code. Centralizing these exceptions in a single audited file with mandatory reasons and a strict 4-rule allowlist prevents ad-hoc regex edits across scripts while guaranteeing security, authorization, secret-scanning, and safety checks can never be silenced.

## Rejected

- Adding a wildcard rule or generic ignore file usable by all CI scripts: risks accidentally suppressing security, authz, or safety gates.
- Hard-coding project-specific paths inside each script's `EXCLUDED` regex: spreads policy across four scripts with no single audit surface or required rationale.
