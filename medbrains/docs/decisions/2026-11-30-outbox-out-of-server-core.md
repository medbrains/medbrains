---
date: 2026-11-30
title: The outbox is not a dependency of server-core
status: decided
area: server
---
## What

`AppState` loses its `outbox: Arc<OutboxRegistry>` field and `medbrains-server-core` no longer depends on `medbrains-outbox`. Nothing read the field: the outbox worker is started in `medbrains-server`'s `main.rs` with the registry `build_outbox_registry()` returns, and that is unchanged. The nine test helpers that built an `AppState` drop the line that filled the field, and the eight crates whose only use of `medbrains-outbox` was that line drop it from their dev-dependencies. Step 3 of the "lean server-core" plan, refs #6289.

## Why

Every crate that imports server-core compiled the outbox and its handlers (webhook, SMS, HL7, PACS) and was rebuilt whenever one changed. After the cut 51 workspace crates reach `medbrains-outbox` instead of 126; the 51 are the domain crates that enqueue jobs themselves, plus the server binary. An unread field is also a false statement about the design: it says handlers can reach the registry through state, and none do.

## Rejected

Keeping the field behind a trait object in server-core, as done for S3: there is no reader, so there is nothing to put behind it. Moving the worker start-up into server-core so the field has a use: the worker belongs to the binary, which is the one place that knows every handler.
