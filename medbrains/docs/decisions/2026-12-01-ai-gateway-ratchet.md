---
date: 2026-12-01
title: A ratchet stops any new place reaching an AI model outside the provider layer (AI gateway G0)
status: decided
area: ci
---
## What

`scripts/check_ai_gateway.py` counts, per file, the lines that build a model client or call an
inference engine directly: a rig provider, an OpenAI-compatible `/chat/completions` or
`/audio/transcriptions` POST, whisper.cpp's `/inference`, an Anthropic, Bedrock, OpenAI,
OpenRouter, Sarvam or Deepgram host, a spawned tesseract / whisper / llama / ollama, or the AI
service's socket. It reads Rust sources and the web and native apps, leaving out tests and comment
lines and the provider layer itself (`medbrains-server-services/src/llm.rs`, `llm/anthropic.rs`).

The counts are compared with `scripts/ai_gateway_baseline.txt`: the simulator (`decision.rs`),
speech to text (`stt.rs`), OCR (`document_ingestion.rs`), plus two permanent exceptions, the eval
CLI (`ai-eval/src/live.rs`, synthetic cases only, no tenant or database) and the Anthropic token
exchange (no model input). A new file or a higher count fails, and so does a drop: a count below
its line, or a line whose file has no sites left, fails until the same PR lowers or deletes the
line, so a migrated site leaves no headroom for a new call. It runs in `make check-all` and in CI's API + UI contracts
job beside the other ratchets.

## Why

Phase G0 of `RFCs/RFC-AI-GATEWAY.md`: from today no new code can reach a model by its own path while
the gateway is built, and each migrated site removes its line. At G8 only the two permanent lines are
left and the check stays a hard fail.

## Rejected

- Widening `check_llm_redaction.py`'s `GATEWAYS`: that check is about redaction and allows the
  simulator as a second gateway; it does not see audio or images.
- One entry per file with no count: a second call added to an already-listed file would pass.
- Letting a drop pass with a note, or an `--update` for the after-merge lowerer
  (`lower_baselines.py`): a PR that forgets the line leaves headroom until the lowerer's PR merges,
  and a later PR could add a direct call into it with CI green. Failing makes the migrating PR fix
  its own line, with no extra mode to keep comments intact.
- Flagging `llm::completion_model` and `llm::extract` callers: those already go through the provider
  layer; they move to `kernel::ai` in G3 to G5, and flagging them now would baseline half the AI code.
- Ollama's `/api/chat` and `/api/generate` paths and port 11434: too generic or only settings
  defaults; rig's ollama provider is caught by `rig::providers`.
