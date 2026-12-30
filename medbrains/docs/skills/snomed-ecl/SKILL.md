---
name: snomed-ecl
description: Write and review SNOMED CT Expression Constraint Language (ECL 2.x) queries for clinical terminology lookups, value sets, and `medbrains-terminology/src/ecl.rs`. Includes corrected ECL 2.x operator precedence rules.
---

# SNOMED CT Expression Constraint Language (ECL 2.x)

> **Modification Notice (Apache-2.0 §4(b)):** Adapted from `aehrc/pathling` `snomed-ecl` (Apache-2.0) for MedBrains. The upstream skill's operator precedence section (`MINUS > AND > OR`) contradicted the SNOMED CT ECL 2.x specification and was replaced below with the spec-compliant bracket rule enforced by `medbrains/crates/medbrains-terminology/src/ecl.rs`.

## Core Focus Operators

| Syntax | Meaning | Example |
|---|---|---|
| `<id>` | Self only | `73211009 \|Diabetes mellitus\|` |
| `<< <id>` | Descendant or self | `<< 404684003 \|Clinical finding\|` |
| `< <id>` | Strict descendant (excludes self) | `< 73211009 \|Diabetes mellitus\|` |
| `>> <id>` | Ancestor or self | `>> 44054006 \|Diabetes mellitus type 2\|` |
| `> <id>` | Strict ancestor | `> 44054006 \|Diabetes mellitus type 2\|` |
| `^ <refsetId>` | Active member of reference set | `^ 723264001 \|Lateralizable body structure refset\|` |

Optional `|term|` labels improve readability and are ignored by the parser.

## Operator Precedence Warning (CRITICAL)

- **Never rely on implicit precedence between `AND`, `OR`, and `MINUS`.**
- SNOMED CT ECL 2.x **forbids mixing different binary operators at the same level without parentheses**.
- Chaining the **same** operator is valid (`A OR B OR C`, `A AND B AND C`).
- Mixing **different** operators without parentheses is a **syntax error** (`EclError::MixedOperators` in `medbrains-terminology/src/ecl.rs`):
  - **Invalid:** `<< 404684003 AND ^ 723264001 MINUS 73211009`
  - **Invalid:** `<< 73211009 OR << 38341003 AND ^ 723264001`
  - **Valid:** `(<< 404684003 AND ^ 723264001) MINUS 73211009`
  - **Valid:** `(<< 73211009 OR << 38341003) AND ^ 723264001`

## MedBrains `ecl.rs` Runtime Bounds

`medbrains/crates/medbrains-terminology/src/ecl.rs` compiles one ECL expression into a single SQL set query over `snomed_transitive_closure` / `snomed_refset_member` (active concepts only):
- Max length: `1,000` chars · Max concept foci: `16` · Max bracket nesting: `8` · Count cap: `100,000`.
- Unsupported today (planned): attribute refinements (`:`), `<!`/`>!` immediate children/parents, `{{ active = true }}`, and history supplements (`{{ + HISTORY-MIN/MOD/MAX }}`).

## Clinical Query Examples

- **All clinical findings (for bounded diagnosis lookup):** `<< 404684003 |Clinical finding|`
- **Diabetes subtypes excluding gestational diabetes:** `<< 73211009 |Diabetes mellitus| MINUS << 11687002 |Gestational diabetes mellitus|`
- **Lateralizable procedures within a surgical hierarchy:** `(<< 387713003 |Surgical procedure| AND ^ 723264001 |Lateralizable body structure refset|) MINUS 387713003`
