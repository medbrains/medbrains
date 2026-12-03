---
date: 2026-12-03
title: Import config refuses a picture with words that point to the emblem picker
status: decided
area: settings
---

## What

Failure that could recur: during the hospital 2 go-live check, a PNG meant for the logo went into
the Settings page header's **Import config** picker, the first file input on the page. The
dry-run parsed every file as JSON and had no error handling of its own, so the app-wide handler
toasted "Action failed: Unexpected token … PNG is not valid JSON". That read as the logo upload
failing, and the gap list recorded it as a blocker. The emblem picker on Branding was never
reached. It resizes the image in the browser, saves a data URL through `PUT /api/setup/branding`,
and shows it again after a reload.

Fix: `readConfigBundle` in `ConfigTransferButtons.tsx` refuses a file that is not `.json` with
"That file is not a configuration export (.json). To set the hospital logo, use Branding → Choose
emblem image." A `.json` file that does not parse is refused with "Export it again", not with the
parser's message. A mock end-to-end spec walks the emblem path (choose, save, reload, still
shown) and the wrong-picker path. No server, schema or permission change.

## Why

The `accept=".json"` attribute only filters the operating system's dialog. Drag-and-drop, the
"All files" option and test tools hand the picker anything. A raw parser error tells an
administrator nothing; a sentence naming the right button does.

## Rejected

- Moving logo upload to a multipart endpoint: the upload already works, and server-side file
  storage was rejected when the emblem was built (2026-11-21 row in `DECISIONS.md`).
- Hiding Import config on the Branding panel: it is a page-level action, and hiding it moves the
  problem rather than explaining it.
