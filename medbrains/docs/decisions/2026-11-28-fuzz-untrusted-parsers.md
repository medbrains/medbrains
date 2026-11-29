---
date: 2026-11-28
title: Fuzz the HL7 and ASTM parsers nightly, as the first step toward OSS-Fuzz
status: decided
area: engineering
---
## What

A cargo-fuzz crate in `medbrains/fuzz/` has two targets. `hl7` covers MLLP unframing, the HL7 v2 parse, the ORU result groups, and field and escape decoding. `astm` covers the E1381 link layer, fed in split reads, and the E1394 record parser. Both read bytes from lab analysers and partner systems before any authentication. Each target checks only that the parser never panics or hangs. The crate is excluded from the workspace. A nightly workflow (`fuzz.yml`, on a schedule or by hand, never on pull requests) runs each target for five minutes and uploads any crash. A crash is reported to the owner, not fixed in the same pull request. The first local run found one within seconds. A `\X..\` hex escape that holds a non-ASCII character makes `hl7::Message::unescape` slice inside a UTF-8 character and panic. Until that is fixed, the `hl7` job fails every night. The next step is an OSS-Fuzz application. That is the owner's to make: it needs a primary contact with a Google account who is a committer.

## Why

These parsers are the code most exposed to input MedBrains does not control. A panic in the bridge drops an analyser connection along with the results on it. The unit tests check messages someone thought to write; a fuzzer checks the ones nobody thought of. The owner approved this on 2026-11-28.

## Rejected

Fuzzing on every pull request: five minutes per target on every PR would load a CI queue that is already shared. Making the fuzz crate a workspace member: it needs nightly and libFuzzer, and it would add both to every build and clippy run. Moving the ASTM parser out of the bridge binary in this pull request, so the target could link it: that is a refactor, so it belongs in its own pull request. For now the target compiles the bridge's source files by path. FHIR JSON and DICOM: no FHIR ingestion parser takes raw bytes today (FHIR is export only), and there is no DICOM parser in the codebase.
