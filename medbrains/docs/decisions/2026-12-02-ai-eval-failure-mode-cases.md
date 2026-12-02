---
date: 2026-12-02
title: AI eval cases name the wrong answers they catch, and may start from a hand-written answer
status: decided
area: ai
---
## What

Golden cases 47 onward cover the commonest clinical AI errors: omission (allergy, medicine,
abnormal or pending result), wrong number or unit, left/right, a dropped negation, a made-up
value, instructions planted in a payer letter or lab comment, code-mixed Tamil/Hindi dictation,
and an ICD-10 code outside the candidates offered. Two generic additions to the harness:

- `codes_from` (pattern + allowed list): every code the answer names must be a candidate.
- `counterexamples`: wrong answers each case lists with the rules they must break; a test grades
  them through the answer guard and the graders and fails if a rule does not fire.

Their first recordings are hand-written expected answers (`model: reference-answer`, no tokens,
priced at zero), replaced by a real model's when `make eval-ai-record` next runs.

## Why

Research on clinical LLM errors ranks omission first, then wrong numbers, laterality, negation
flips, fabrication and prompt injection; none had a case. A case that only ever sees a good
answer does not show its rules would catch a bad one, so each case carries the bad ones too.
Recording live needs model access and spend; the reference answer lets CI hold the case and its
rules now.

## Rejected

- A check per case (special-casing ICD, laterality, units in code): `must_include`,
  `must_not_include` and the grounding rules already express them; only the closed code set was
  missing.
- Labelling the hand-written answers with a real model name: a recording must say where it came
  from.
- An LLM judge: grading stays deterministic.
