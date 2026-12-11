---
date: 2026-12-11
title: Mission-critical cybernetic and non-hackable hospital UI principles
status: decided
area: security
---

## What

Adopt seven UI and edge security pillars across MedBrains Web, `medbrains-proxy`, and `medbrains-server`:
1. **Cross-origin isolation:** Emit `Cross-Origin-Opener-Policy: same-origin-allow-popups` (preserving Razorpay/Cashfree/OAuth popups) and `Cross-Origin-Resource-Policy: same-origin` on non-passthrough responses.
2. **Fetch Metadata guard:** Reject `Sec-Fetch-Site: cross-site` mutations (`POST`/`PUT`/`PATCH`/`DELETE`) with `403`, allowing safe methods, native/CLI clients, cookie-free Bearer/API-key calls, and explicit public/webhook/ABDM/NHCX paths.
3. **Staged Trusted Types:** Emit `Content-Security-Policy-Report-Only: require-trusted-types-for 'script'` until React 19 and print-popup `document.write()` sinks are audited and removed.
4. **Build-time SHA-384 SRI:** Stamp `integrity="sha384-..."` and `crossorigin="anonymous"` on local `/assets/...` scripts/stylesheets in `dist/index.html` and refresh `.br`/`.gz` copies.
5. **Fintech idempotency, dark-cockpit alerts, passkey step-up, and ward-PC idle lock + PHI wipe.**

## Why

Hospitals run on shared ward PCs and intermittent links. Layering edge isolation, Fetch Metadata, SHA-384 SRI, and Report-Only Trusted Types hardens the browser boundary without breaking payment popups, mobile clients, or clinical workflows.

## Rejected

- **Bare `COOP: same-origin`:** Breaks Razorpay, Cashfree, and OAuth checkout popups by severing `window.opener`.
- **Enforcing Trusted Types immediately:** Breaks React 19 and legacy `document.write()` print popups before sinks are migrated.
- **Blocking absent `Sec-Fetch-Site`:** Breaks native iOS/Android apps, CLI tools, and server-to-server webhooks.
