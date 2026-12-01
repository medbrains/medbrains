---
date: 2026-12-01
title: A hospital chooses an India-safe AI provider on its settings card, and sees where its AI calls go
status: decided
area: ai
---

## What

- The card offers: follow the server (`AI_PROVIDER`), `off`, an on-prem model (`ollama`), Bedrock
  in India, and Anthropic labelled "outside India, synthetic or test data only"; the PUT refuses
  anything else. Bedrock is refused when the server's Bedrock region is outside India.
- An on-prem model needs an address on loopback or the hospital's private network: the dictation
  rule, moved to `llm::local_address` so both use one check. The AI call re-checks it.
- One precedence, `llm::provider_from`, for every AI call and the card: the hospital admin's
  choice (`off` included), else `AI_PROVIDER`, else the built-in default. The card shows the
  effective provider and who chose it. The built-in default changes in the next pull request
  (gateway decision D1).

## Why

The card offered Anthropic only; a provider it stored silently overrode `AI_PROVIDER`.

## Rejected

- The server's `AI_PROVIDER` winning over the hospital: an admin's `off` has to hold.
- A free-text provider: an unknown value only failed at the first AI call.
- A host name for the on-prem model: what it resolves to can change after the check.
