# AI evals are the AI features' test cases

Every AI feature in MedBrains is tested by golden cases in `crates/medbrains-ai-eval`: a
synthetic source record, the question asked about it, and what a correct answer must and must
not say. The harness builds the request exactly as the feature does (its system prompt, every
text through the redactor) and grades the answer with fixed rules: exact, grounded, nothing
added, no identifier leaked.

## The rule

- **Any AI change adds or adjusts golden cases in the same pull request**: a prompt, a model,
  a guard, the redaction, a tool, or what the assistant may read. A change no case would catch
  is not tested.
- **`make eval-ai` must pass.** It replays the recorded answers in `cases/recorded/`: no key,
  no network. CI runs it (job "AI evals") when AI code changes and on every push to `main`.
- **A model or provider swap happens only after `make eval-ai-live` passes** against the new
  model, on the synthetic cases only. `make eval-ai-record` then saves its answers as the new
  recordings, and the recordings change in the same pull request as the swap.
- **Synthetic data only.** No case holds a real patient, and the live runs send nothing else.

## Commands

```sh
cd medbrains
make eval-ai          # offline, from recordings (what CI runs)
make eval-ai-live     # the real model, synthetic cases (Bedrock ap-south-1, or EVAL_AI_PROVIDER=anthropic)
make eval-ai-record   # re-record the golden answers after a deliberate change
```

`cargo run -p medbrains-ai-eval -- --only 03,17` runs just the cases a change touched.
