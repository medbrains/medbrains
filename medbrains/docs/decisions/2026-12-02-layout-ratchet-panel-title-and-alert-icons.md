---
date: 2026-12-02
title: The side-panel title wraps and alert glyphs are 16px, so the layout ratchet passes without a baseline raise
status: decided
area: web
---
## What

Failure and fix. Refs #6289.

- **What happened:** the "Web layout ratchet (mock)" job failed on every web pull request (#6459, #6475, #6477) on `/emergency` and `/ambulance` (earlier `/lab` and `/indent`), for findings none of those PRs made.
- **Cause:** the job is skipped on pushes to `main`, so drift lands there unseen. Two findings had landed:
  - `PanelHeader` truncated the app name with an ellipsis and no way to recover it, so "Emergency / Casualty" lost 3px of text under the SC 1.4.12 text-spacing override (`text-clipped`, scroll 182 in a 179 box).
  - The seam `Alert` drew its tone glyph at 15px, set in `Alert.tsx` and forced again in `alert.module.scss`, off the Carbon 16/20/24/32 icon sizes (`icon-size`, `circle-x` on `/lab`).
- **Fix:** the panel title wraps instead of truncating; the alert and toast tone glyphs are 16px (TSX and SCSS). `e2e/ui-layout-baseline.json` is untouched.

## Why

The ratchet only fails on a finding the baseline does not list, and both findings were real: a clipped clinical app name is lost content for anyone using text spacing, and a 15px glyph breaks the icon-size rule. Fixing the shared seam `Alert` once covers every screen that draws one, and also clears the existing 15px alert-triangle entries.

## Rejected

- **Adding the findings to the baseline:** owner-only, and it would hide a real clipping.
- **A `title` tooltip on the truncated name:** the probe accepts it, but it recovers the text only on hover.
- **Fixing the 15px only in `Alert.tsx`:** the SCSS rule forced 15px regardless, so the finding would have stayed.
