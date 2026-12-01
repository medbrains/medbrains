---
date: 2026-12-01
title: Every AI call goes through one kernel gateway, local first, off by default, drafts only
status: decided
area: ai
---
## What

The owner approved the kernel AI gateway plan (`RFCs/RFC-AI-GATEWAY.md`) and its ten decisions, all
as recommended:

- **D1** With nothing configured the AI provider is local only. A cloud provider is an explicit
  choice per capability by the admin.
- **D2** A missing AI switch means off (box, tenant, capability). One migration writes
  `enabled=true` for tenants using AI today, so nothing changes for them. `assistant_enabled` gets
  one meaning.
- **D3** `CloudStt` (cloud speech, off by default) is removed in G4b. Audio and images never leave
  the box; it comes back at V6 only if a hospital asks, as a new decision.
- **D4** Cloud tokens have a hard monthly cap per tenant. Local use is metered and limited by the
  AI service's queue and the rate limits, not capped.
- **D5** OCR text used only for search is exempt from Draft/Accepted. Anything structured from it is
  a Draft.
- **D6** RFC-AI-CLINICAL-FLOWS §5.2 is amended: the gateway takes a pool and claims, not
  `&mut Tx`. Admission and settlement are short units of work; the model call runs outside any
  transaction.
- **D7** The AI service binary ships on the data partition as a signed optional component, never
  on the system partition.
- **D8** The kernel denies privilege-changing permissions (roles, access matrix, relation tuples,
  API keys) whenever a token carries `act`. Lands in G1a.
- **D9** AI rate limits live in process, per node, in a bounded map. A shared store comes with
  multi-node; until then the limits multiply by node count.
- **D10** The simulator stays, moved onto the gateway in G3c and treated as real data.

## Why

Ten places reach a model today and three of them bypass the shared path (simulator, speech, OCR).
With nothing configured the provider is a cloud outside India, AI is on unless switched off, and
nothing meters tokens. One gateway in the kernel gives complete mediation: one kill switch, one
permission and basis check, one route rule (media local, real data India-resident), one budget, one
audit row with no words, and drafts a person must decide. D6 because a 45 s draft held inside a
transaction holds a pool connection and trips the idle-in-transaction timeout under load.

## Rejected

- D1: cloud as the default (today's behaviour): PHI-class text to a non-India host on a fresh install.
- D2: missing switch = on: a feature that reads as switched off keeps running.
- D3: keeping `CloudStt` behind its admin toggle: one toggle sends audio off the box, and the media
  rule needs an exception.
- D4: capping local tokens too: switches off a helper that costs nothing.
- D5: Draft/Accepted for every scan: MRD clerks blocked on bulk scans for text that is only an index.
- D6: the `&mut Tx` signature in RFC-AI-CLINICAL-FLOWS §5.2: a transaction held across a model call.
- D7: the system partition: it is at about 1,292 of 1,300 MB and the next addition fails the build.
- D8: relying on `EffectClass` alone: one mis-classed tool becomes an escalation.
- D9: Postgres or Redis rate limits now: more mechanism than one node needs.
- D10: removing the simulator, or gating it to non-production tenants only: it is in use; through the
  gateway it spends the same budget under the same rules as everything else.
- A gateway outside the kernel (in `server-services`): bricks that do not link it could still build
  their own client, and the authz, audit and config pieces it reuses are kernel pieces.
