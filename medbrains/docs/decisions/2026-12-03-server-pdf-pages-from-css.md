---
date: 2026-12-03
title: Server PDFs repeat the patient and count pages with CSS page margin boxes
status: decided
area: print
---

## What

The base layout every server-rendered PDF extends (`medbrains-print/src/engine.rs`) puts, on
every page, a running line in the top margin (`@page @top-left`, filled by a document's
`running_identity` block) and "Page X of Y · printed <hospital time>" in the bottom margin
(`@page @bottom-right`). Headings keep with the text after them, table rows and the signature
block are not split, and paragraphs keep at least two lines at a page break. The case sheet
fills the running line with "Case sheet · name · UHID · age · sex" and lets a long note flow
across pages instead of pushing it whole onto the next one.

## Why

A case sheet that runs to a second page lost the patient's name and UHID on every page after
the first: a loose page could not be matched to its patient (two identifiers, IPSG 1), and
nothing said a page was missing. The owner asked for page-aware printing for every server
document (2026-12-03). Chromium has printed CSS margin boxes with `counter(pages)` since
release 131, and both renderers we run (Gotenberg 8 and rustenberg) print through it.

## Rejected

- **The renderer's header/footer HTML**: rustenberg does not take `headerHtml`/`footerHtml`,
  so it would work on one renderer and silently not on the other.
- **A repeated `thead` holding the identity**: needs every template rebuilt around one table,
  and gives no page count.
- **Keeping each note on one page**: a note longer than the space left moved whole to the next
  page and left the first page nearly blank.
