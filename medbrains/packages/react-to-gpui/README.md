# `@medbrains/react-to-gpui`

Deterministic design-token generator turning `packages/design-system/src/theme` into `cargo fmt`-clean Rust for GPUI (`gpui` 0.3.0 + `gpui-component` 1.0.0).

## Usage

```bash
node packages/react-to-gpui/bin/tokens-to-gpui.mjs --stdout
node packages/react-to-gpui/bin/tokens-to-gpui.mjs --out apps/desktop-native/src/theme/tokens.generated.rs
node packages/react-to-gpui/bin/tokens-to-gpui.mjs --check apps/desktop-native/src/theme/tokens.generated.rs
```

## Architecture (Phase 1 — #6992)

- Reads `figma-varspec.json`, `tokens.ts`, and `mantine.ts` with zero external npm dependencies.
- Emits `MbThemeTokens` (`MbTokens`), `MbPalette`, `MbThemeColorSlots`, `MbEmergencyCodes` (`EmergencyCodes`), `MbSpacing`, and `MbControlHeights` using `gpui::{Hsla, Pixels, px, rgb, rgba}` and `///` docs on every item.
- Enforces dark neutral greys (`#111315`/`#17191c`/`#1c1f23`, never navy), Carbon sharp `0px` radii, and fixed emergency codes; `src/css-vars.json` maps `--mb-*` and `--code-*` vars to Rust field paths.
