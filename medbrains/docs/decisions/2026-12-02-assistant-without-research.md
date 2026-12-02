---
date: 2026-12-02
title: The assistant records a research request through a hook installed by medbrains-wiring, and does not offer the tool without it
status: decided
area: architecture
---
## What

`medbrains-ai` no longer depends on `medbrains-research`. Its one use was the assistant's `prepare_research_export` tool, which called `medbrains_research::create_request`. The assistant now owns a small `ExportAsk` and `install_export_preparer(fn)` (a `OnceLock` function pointer, the pattern of the other brick hooks); `medbrains-wiring` installs `research_export::prepare`, which calls the same `create_request` with the same permission check, validation and `"assistant"` marker. The `shared-brick runtime medbrains-ai medbrains-research` line leaves `scripts/brick_edges.baseline.txt`.

When nothing is installed (a binary built without research) the tool is not given to the model at all, as it is not given to someone without `research.dataset.export`; if it were called anyway, it answers "this server has no research module".

## Why

OPD dictation uses the assistant, so every OPD (EMR) build compiled research, the only crate outside Registration, OPD and Pharmacy left in a Pharmacy + EMR selection. A shared crate must not depend on a brick (`check_brick_edges`).

## Rejected

- Moving the tool into `medbrains-research`: the agent is assembled inside `medbrains-ai`, so research would have to plug tools into the agent, a bigger port for one tool.
- Cutting dictation's dependency on the assistant instead (it uses only `session_for`, the redaction session): worth doing for build time, but the assistant's research edge would still reach every other brick that uses the assistant, and the shared-to-brick edge would stay.
- Offering the tool and refusing at call time: the model would plan around a request it can never make.
