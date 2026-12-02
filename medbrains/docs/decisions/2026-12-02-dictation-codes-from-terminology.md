---
date: 2026-12-02
title: Dictated diagnoses get codes from the terminology search; the model only ranks them
status: decided
area: ai
---
## What

The dictation model writes diagnoses in words only (MB-219). The diagnosis picker's search
(`search_terminology`, same permission check) finds up to 3 active codes per diagnosis in the
system the hospital codes in; one redacted call to the same local model may re-order them, and
any other code it answers is dropped (`coding.rs`); if ranking fails the search order stands.

## Why

Free-text ICD codes from a model were right about a third of the time (NEJM AI, 2024). A shown
code now always exists in the hospital's terminology. Reusing the picker adds no outbound path.

## Rejected

- Checking the model's code by shape or against the catalogue: the model stays the source.
- Per-code accept chips writing structured diagnoses: a bigger change, a follow-up.
