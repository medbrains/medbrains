---
date: 2026-11-30
title: Merge low-risk pull requests automatically once Gitar, our rules and CI all agree
status: decided
area: engineering
---
## What

A scheduled workflow merges a pull request without the owner's review only when all four agree: Gitar's latest review is "Approved" and "Low risk"; the body says "Risk class: low"; no changed path is sensitive (clinical, money, access, patient data, OS update, signing, migrations, CI, hooks, or these rules); and every check is green with no conflicts. Everything else keeps waiting for the owner. Gitar's review only counts if written after the head commit was pushed, a renamed file counts under its old path too, a pull request with no check runs yet waits, and the merge is pinned to the commit that was checked (`--match-head-commit`) after re-running the release freeze. The rules are `medbrains/scripts/auto_merge_eligible.py`, with a self-test.

## Why

The review queue grew past what the owner can read, while many pull requests are formatting, docs, tests or tooling that need no judgement. Gitar already rates risk; a fixed path rule stops a confident but wrong AI review from letting a dose, money or access change through, and a change to the rules themselves can never merge itself.

## Rejected

Auto-merge on green CI alone: CI cannot judge clinical correctness or money rules. Gitar's rating alone: an AI must not make the final call on anything touching patients or money. Keeping owner review for everything: the queue kept outgrowing it.
