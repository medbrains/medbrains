---
date: 2026-12-01
title: The AI golden cases are the AI features' test cases, and CI runs them offline
status: decided
area: ai
---

## What

`make eval-ai` (the golden cases in `crates/medbrains-ai-eval`, replayed from recordings, no key,
no network) runs in CI as the job "AI evals" when AI code changes (`medbrains-ai*` crates, the
dictation crate, `medbrains-core/src/ai_*`, the server's `llm` module, or `ci.yml`) and on every
push to `main`. Any AI change adds or adjusts golden cases; a model swap waits for
`make eval-ai-live` on synthetic data (`docs/AI-EVALS.md`). The job is not a required check:
making it one is the owner's decision.

## Why

The owner: evals are our test cases. The suite existed but nothing ran it, so a prompt, guard or
redaction change could break an AI answer with every check green.

## Rejected

- Running it on every pull request: it builds the eval crate and its dependencies, which a
  change outside AI code cannot affect.
- Running `make eval-ai-live` in CI: it needs model access and sends requests out; the offline
  replay checks the request building, redaction and grading without either.
- Folding it into the "Rust tests" job: its failure should read as an AI answer that changed,
  not as a unit test.
