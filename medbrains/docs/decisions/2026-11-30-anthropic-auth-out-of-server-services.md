---
date: 2026-11-30
title: The Anthropic sign-in is installed by the server binary, not compiled into server-services
status: decided
area: server
---
## What

`medbrains-server-services` no longer depends on `medbrains-anthropic-auth`. `llm::anthropic` keeps `access_token()`, which now calls a sign-in function installed once at boot with `llm::anthropic::install_sign_in`; `medbrains-wiring`'s `install_all` (called once by the server's `routes::build_router`) installs the workload-identity-federation sign-in it already used (`medbrains-wiring/src/anthropic_sign_in.rs`), so the server binary and the integration-test app both get it. Same token, same cache, same `ServiceUnavailable` message on failure; a binary that installs nothing answers `ServiceUnavailable` ("this binary has no Anthropic sign-in"), as an unconfigured federation already did. Step 3 of the "lean server-core" plan, refs #6289.

## Why

`medbrains-anthropic-auth` carries `aws-config` and `aws-sdk-sts`, and every crate that imports server-services compiled them, though only the LLM layer's Anthropic path signs in. After the cut 2 workspace crates reach `medbrains-anthropic-auth` instead of 42. A plain `fn` pointer in a `OnceLock` is the smallest hook: no trait, no new crate, and no new `AppState` field (which would touch every test that builds one).

## Rejected

A field on `AppState`: nine test helpers build `AppState` by hand, and the token is resolved in `llm::resolve_config`, which has the state, but the field would be a trait object only to carry one function. A trait in server-services with an impl in the binary: one implementation, same effect as the function pointer with more code. Moving `llm::anthropic` into the binary: the AI routes in other crates resolve their model through `llm`, so they would lose Anthropic.
