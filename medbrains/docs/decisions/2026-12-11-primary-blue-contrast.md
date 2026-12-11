---
date: 2026-12-11
title: Keep WCAG 2.2 AA on default primary blue and enforce AAA in High Contrast mode
status: decided
area: design-system
---

## What

Keep WCAG 2.2 AA contrast on the default light and dark themes (MB-233): brand blue
`#0F62FE` (`--mb-primary`) remains the primary fill with white text (`5.0:1`, above AA's
`4.5:1` floor), and `--mb-primary-text` (`#0043CE` on light paper at `7.79:1`, `#78A9FF` on
dark neutral grey) remains the token for small text, links, and focus rings. Target full
WCAG 2.2 AAA (`>= 7:1` across interactive fills and surfaces) strictly inside opt-in High
Contrast mode (`:root[data-high-contrast="true"]` in
`apps/web/src/styles/display-preferences.scss`, which currently strengthens borders and
focus rings; adding the `#0043CE` primary-fill token override + contrast test is tracked as
the next small web follow-up).

## Why

The default theme was locked on 2026-10-24 to match the MedBrains brand blue (`#0F62FE`)
with comfortable shift-long legibility across light paper and neutral-grey dark surfaces.
Darkening the default primary fill to hit `7:1` against white pushes `#0F62FE` into deep
navy, losing brand recognition and making primary buttons harder to distinguish from dark
chrome. Separating default AA from opt-in AAA gives low-vision staff strict `>= 7:1`
contrast without degrading the default clinical UI.

## Rejected

- **Darkening the default primary fill to `#0043CE` everywhere:** breaks visual continuity
  with the website and Figma colour spec (`figma-varspec.json`) and lowers separation from
  dark-mode chrome.
- **Dropping AAA or High Contrast mode:** hospitals employ staff with low vision and run
  screens under harsh ward glare; an opt-in AAA layer (`data-high-contrast="true"`) solves
  that cleanly without compromising the default palette.
