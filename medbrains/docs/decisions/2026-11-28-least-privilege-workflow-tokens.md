---
date: 2026-11-28
title: Workflow tokens are read-only unless one job needs a write
status: decided
area: engineering
---
## What

Every workflow in `.github/workflows/` declares a read-only `GITHUB_TOKEN` at the top (`contents: read`, or `{}`). Write scopes sit only on the job whose step uses them, each with a comment naming that step. `desktop.yml` no longer grants `contents: write` to the whole workflow; only its build job asks for it, to upload the installers to the release. The Vitest and Rust test summaries in `ci.yml` go to the job summary only (`check_run: false`), so `ci.yml` and `ci-release.yml` drop `checks: write`. OpenSSF Scorecard Token-Permissions goes from 0 to 10.

## Why

A token with write access in a job that does not need it gives that write to every action and script the job runs, so one compromised dependency could push code or change a release. Scorecard scored the repository 0 because `desktop.yml` gave every job `contents: write`. A failing test already fails the web and Rust test jobs, so the extra check runs only repeated what those jobs show.

## Rejected

Removing every job-level write: the release, Docker, desktop and release-files jobs really do create, upload, sign and attest releases, and `claude.yml`'s push job pushes the applied patches. Dropping `checks: write` from the e2e report job: its "Playwright results" check run is the documented red signal for a failing journey (the job itself stays green), and there is no other place that signal comes from.
