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

## What a case can check

Besides `must_include` / `must_not_include` (regexes, all or none) and the grounding rules
(no number, drug or placeholder the record lacks):

- `codes_from`: `{ "pattern": <regex for a code>, "allowed": [...] }` — every code the answer
  names must be one of the candidates (ICD-10 suggestions may come only from the list offered).
- `counterexamples`: wrong answers the case must catch, each with the rules it must break.
  `cargo test -p medbrains-ai-eval` grades them through the same guard and graders, so a case
  whose rules pass anything fails the build.
- `why`: one line on why the case matters clinically (not graded).

A recording whose `model` is `reference-answer` is hand-written: the expected answer, not a
model's. It proves the case and its graders; `make eval-ai-record` replaces it with a real one.

## Commands

```sh
cd medbrains
make eval-ai          # offline, from recordings (what CI runs)
make eval-ai-live     # the real model, synthetic cases (Bedrock ap-south-1, or EVAL_AI_PROVIDER=anthropic)
make eval-ai-record   # re-record the golden answers after a deliberate change
```

`cargo run -p medbrains-ai-eval -- --only 03,17` runs just the cases a change touched.
