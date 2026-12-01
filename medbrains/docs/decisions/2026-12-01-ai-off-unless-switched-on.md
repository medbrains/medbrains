---
date: 2026-12-01
title: With nothing configured AI is local only, and a missing AI switch means off
status: decided
area: ai
---

## What

The owner's kernel AI gateway decisions D1 and D2 (2026-12-01), applied:

- **D1.** With no provider chosen by the hospital and no `AI_PROVIDER` on the server, AI calls go
  to the hospital's on-prem model (`ollama`), never to a cloud. The OpenRouter-if-its-key-is-set
  and Anthropic fallbacks are gone; a cloud provider needs an explicit choice.
- **D2.** The AI switch (`ai.config.assistant_enabled`) is on only when stored as `true`. One
  reading, `llm::ai_switched_on`, for the assistant, dictation drafts and the settings card.
  Migration 1503 switches AI on for every hospital that uses it today (AI settings saved, an
  assistant conversation or a dictation session), keeps an explicit off, and clears the
  "anthropic" the old card wrote on every save so those hospitals follow their server.

Not here: removing cloud speech-to-text (D3, gateway phase G4b, its own pull request); the
settings card does not offer it. Extraction features (code and course generation, the
simulator) do not read the switch yet; with D1 they reach only a provider someone chose or the
on-prem model.

## Why

A hospital nobody configured got AI on, sent to a cloud outside India. Fail-safe defaults: off
until a person turns it on, and local unless a person chooses a cloud.

## Rejected

- Flipping the default without a migration: every hospital using AI today would lose it on upgrade.
- Switching every existing hospital on: one that never used AI should start off like a new one.
- Keeping the OpenRouter fallback for development: a key in the environment is not a choice.
