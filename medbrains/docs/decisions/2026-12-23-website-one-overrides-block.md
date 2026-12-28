---
date: 2026-12-23
title: "Failure: a second overrides block in website/package.json hid the website's security pins"
status: decided
area: supply-chain
---

## What

#7207 added `pnpm.overrides` (`domutils >=4.1.0`) to `website/package.json`. pnpm 10 applies only
one overrides block, so the seven pins in `website/pnpm-workspace.yaml` stopped applying and the
lockfile fell back to css-what 7.0.0 (GHSA-2xp8-p559-r942, GHSA-4x64-245j-54h4,
GHSA-9j36-46c5-8qff reopened). Fix: the package.json block is deleted and domutils is pinned in
the workspace yaml next to the others (`domutils@>=1.3.0 <4.1.0: 4.1.2`). All website overrides
live in `website/pnpm-workspace.yaml` only.

The website keeps domutils 4.1.2, unlike `medbrains/`, which ignores the two domutils advisories
until 2027-01-22 because Docusaurus' css-select 5 breaks on domutils 4. On the website the only
consumer is svgo 4 > css-select 6, and svgo passes css-select its own DOM adapter, so the
`isTag`/`hasChildren`/`isText` helpers that domutils 4 removed are never called. Checked by running
svgo on a `<style>` SVG (inlineStyles goes through css-select) and on a site mascot. The website
build itself never loads svgo: astro runs it only when `experimental.svgOptimizer` is set, and
`website/astro.config.mjs` does not set it.

## Why

The workspace yaml already said "pnpm reads only one overrides block"; #7207 added the second
block anyway and nothing checked the lockfile's `overrides:` header against the yaml.

## Rejected

- Keeping both blocks: pnpm silently drops one of them.
- Dropping domutils to 3.x with an audit-ignore like `medbrains/`: not needed, domutils 4 works
  with svgo, and the website has no audit-ignore list to extend.
