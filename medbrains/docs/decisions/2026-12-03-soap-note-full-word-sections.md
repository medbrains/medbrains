---
date: 2026-12-03
title: SOAP notes are written in full-word tabs on large screens and stacked on tablets
status: decided
area: clinical-notes
---

## What

The consultation note's sections carry full headings: "Subjective (history, complaints)",
"Objective (exam, vitals)", "Assessment (diagnosis)", "Plan (treatment, advice, follow-up)". From
1200 px wide they are tabs, each saying "Written" or "Empty" in words, Alt+1…4 to jump; below that
they stack in one column. Under them, a bar gives the draft state in words, "Ctrl+Enter saves now"
and a full-size **Sign note** button. Ctrl+Enter saves at once; nothing signs on its own.

Earlier notes (a second pull request) are one card per visit, newest first and open, with the four
parts as headed paragraphs, two by two on a large screen, not tabs: reading is comparing, and a
visit's plan should sit beside its assessment.

## Why

The owner found the SOAP note hard to see before a hospital went live, and asked for tabs on large
screens rather than a long scroll. On a tablet four tabs are cramped, so the sections stack there.

## Rejected

- Single-letter or icon-only section tabs: a letter is not a label, and a screen reader reads "S".
- A sticky Save/Sign bar: the case-sheet card clips overflow, so it would not stick. The tab editor
  is kept short enough for Sign to stay on a 1366×768 screen instead.
