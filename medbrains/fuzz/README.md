# Fuzz targets

Fuzzing for the parsers that read bytes MedBrains does not control. Each target only
checks that the parser never panics or hangs, whatever it is given. None of them need a
database or a network.

| Target | What it reads | Source |
|---|---|---|
| `hl7` | HL7 v2 from analysers and partner systems: MLLP unframing, message parse, ORU result groups, field and escape decoding | `crates/medbrains-adapter-sdk/src/hl7/` |
| `astm` | ASTM E1381 link layer and E1394 records from lab analysers (Sysmex class) | `crates/medbrains-bridge/src/astm.rs` |

This crate is excluded from the workspace (`exclude = ["fuzz"]` in `../Cargo.toml`), so
normal builds, clippy and `Cargo.lock` never see it.

## Run

You need nightly Rust and `cargo install cargo-fuzz --locked --version 0.13.2`. Run
`scripts/build_guard.sh --wait` first. Use a scratch corpus so the committed seeds stay
as they are:

```sh
cd medbrains/fuzz
mkdir -p /tmp/fuzz-corpus-hl7
CARGO_TARGET_DIR=/tmp/fuzz-target cargo +nightly fuzz run hl7 /tmp/fuzz-corpus-hl7 seeds/hl7 \
  -- -max_total_time=120 -timeout=10
```

To run `astm`, use the same command with `astm` in place of `hl7`. A crash is written to
`artifacts/<target>/`. Shrink it with `cargo +nightly fuzz tmin <target> <file>` and
replay it with `cargo +nightly fuzz run <target> <file>`.

The seeds in `seeds/` are synthetic copies of the unit-test fixtures. Never add a real
message: an analyser's output names a patient.

CI runs each target for five minutes every night (`.github/workflows/fuzz.yml`) and
uploads any crash as an artifact.
