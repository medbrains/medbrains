---
date: 2026-11-30
title: Layout, target-size and icon-size checks run as ratchets on every web screen
status: decided
area: engineering
---
## What

Two checks, both ratchets: today's findings are listed in a baseline and only a new one fails. Refs #6289.

1. **Layout ratchet**, `apps/web/e2e/mock/ui-layout-ratchet.spec.ts`, against the mock API (no server). Every screen the navigation routes to (the list `module-smoke.spec.ts` uses, now shared from `e2e/mock/screens.ts`) at 1366, 768, 390 and 320 CSS px, at 200% zoom (a 683x384 viewport) and with the SC 1.4.12 text-spacing override. Rules and what they map to:

   | Rule | Standard |
   |---|---|
   | `page-horizontal-scroll`, `element-off-viewport` | WCAG 2.2 SC 1.4.10 Reflow (320px; a table, map or code block may scroll in its own container) |
   | `text-clipped` | SC 1.4.4 Resize text, SC 1.4.12 Text spacing |
   | `text-overlap` | SC 1.4.12, Carbon layout |
   | `icon-size` (rendered) | Carbon iconography 16/20/24/32; Material 24dp default; Apple SF Symbols scale with text |
   | `axe:target-size` | SC 2.5.8 Target size (minimum), 24x24 |
   | `target-below-44` at 390px | Apple HIG 44pt, Material 48dp: a warning, an error on a kiosk/mobile/bedside path |
   | `axe:button-name`, `axe:link-name`, `unnamed-control` | SC 4.1.2 Name, role, value (icon-only buttons) |
   | `axe:scrollable-region-focusable` | SC 2.1.1 Keyboard |
   | `focus-not-visible` (first 12 Tab stops) | SC 2.4.7 / 2.4.13 Focus appearance |

   Baseline: `apps/web/e2e/ui-layout-baseline.json`, keyed screen, then `mode|rule|selector`. Selectors drop row indices, generated ids and Mantine's hashed classes, so twenty clipped rows are one finding and a Mantine upgrade does not reset every key. An axe node is named by the element it points at, with the same describer the layout probes use, because axe's own target is usually a bare generated id that would leave an empty key. A screen that falls into the route error boundary ("Screen unavailable") is never measured: it fails, unless it is listed in `unrendered` as known to crash in mock mode (14 screens today, which the first baseline had wrongly recorded from the crash page), and `--update` keeps the old entries of a screen that rendered before but not in this run, so a flaky run cannot exempt it. Report: `python3 scripts/ui_layout_ratchet.py report`. Regenerate (owner only): run the spec with `UI_LAYOUT_UPDATE=1`, then `python3 scripts/ui_layout_ratchet.py --update` (`--results DIR` takes a CI artifact). CI: job `web-layout` in `ci.yml`, three workers, 45-minute cap, report in the step summary and the `ui-layout-report` artifact.
2. **Icon-size lint**, `scripts/check_icon_sizes.py`: a literal `size={N}` outside 16/20/24/32, or `stroke={N}` outside 1.5-2, on an icon imported from `@tabler/icons-react`, counted per file; a rise fails (`contracts` job, `make check-icon-sizes`). Baseline `scripts/icon_sizes_baseline.json`.

The `web-layout` job starts with `continue-on-error: true`. The baseline was made on macOS; Linux rasterises the same bundled fonts a pixel differently, so a borderline clip can differ. Once the owner regenerates the baseline from the job's Linux artifact, the line comes out and the job blocks.

## Why

Owner, 2026-11-30: screens overflow at phone width, icons come in a dozen sizes, and nothing caught it. The first three axes of Reflow, text spacing and resize had no automated check at all. axe-core has no reflow rule, so only the layout probes (`e2e/helpers/layout-probes.ts`, one `page.evaluate`) are new; target size, names and scrollable regions are axe's own rules, and the 44px, unnamed-control and focus checks are the existing `e2e/helpers/wcag.ts` helpers split into collectors. A ratchet, because fixing 1,200 icon literals and every clipped label is a separate job and should not block every open PR.

## Rejected

- **Biome GritQL plugin for icon sizes**: Biome 2 runs plugins, but a plugin reports every existing literal as an error with no per-file baseline, so it would turn every PR red on day one.
- **stylelint-declaration-strict-value for literal px in SCSS**: a new dev dependency, which needs the supply-chain cooldown and owner review; left for a separate PR.
- **A new accessibility framework (pa11y, Lighthouse CI)**: axe-core 4.11.4 is already installed and covers the rules it has; the rest is a few dozen lines.
- **Running inside the E2E workflow**: it needs a live server and is report-only; the mock API needs neither.
- **Keys with nth-child indices**: they move whenever a row is added in the mock data and would show old findings as new.
