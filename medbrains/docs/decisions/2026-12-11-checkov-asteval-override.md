---
date: 2026-12-11
title: Override checkov's asteval pin to the fixed release and install checkov with --no-deps
status: decided
area: ci
---

## What

`.github/requirements/checkov.generated.txt` is compiled with `--override asteval==1.0.10`, and
`security.yml` installs it with `pip install --no-deps --require-hashes`. Drop both once a checkov
release allows asteval 1.0.9 or later.

## Why

Every checkov release up to 3.4.14 pins `asteval==1.0.6`, which has two sandbox escapes
(GHSA-89v8-rhwq-hf77, GHSA-9w56-46f6-3qhx). checkov evaluates Terraform expressions from the
scanned tree with asteval, so a pull request's `.tf` could reach them. pip refuses the conflicting
pin, so it must not resolve dependencies; the file already lists every one, hash-pinned. A local
scan of `medbrains/infra` gave identical results with 1.0.6 and 1.0.10.

## Rejected

- **Upgrading checkov:** no release fixes the pin.
- **Waiting for upstream:** leaves a known sandbox escape in a job that runs on pull requests.
- **Dropping checkov:** it is the repo's Terraform and Dockerfile scanner.
