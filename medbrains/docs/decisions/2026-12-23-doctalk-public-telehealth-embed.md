---
date: 2026-12-23
title: Auto-provision OPEN Google Workspace Meet rooms and allow HTTPS iframe embeds on /book/* for DocTalk EasyBook
status: decided
area: telehealth
---

## What

1. `GoogleMeetCreateHandler` now creates Meet spaces with `config: { accessType: "OPEN", entryPointAccess: "ALL" }` and falls back from `medbrains/{env}/{tenant}/google-*` to `medbrains/{env}/platform/google-*` when a clinic does not configure its own Bring-Your-Own Google Workspace OAuth credentials.
2. `POST /api/public/appointments/book` accepts optional `is_telehealth` and `video_provider` fields and atomically creates a `tele_consultations` row plus its `meeting.<provider>.create` outbox event inside the same transaction.
3. A route-scoped middleware (`embed_headers::allow_public_booking_embed`) relaxes `X-Frame-Options` and rewrites `frame-ancestors 'none'` to `frame-ancestors https: http://localhost:* http://127.0.0.1:*` strictly on `/book` and `/book/*`.

## Why

DocTalk (`docta.lk/easybook.js`) drops a 1-line booking widget onto clinic websites and runs Starter Clinic telehealth consults on MedBrains's paid Google Workspace plan at zero per-minute video markup. Without `OPEN` accessType, patients on mobile browsers without Google Workspace accounts are blocked in the lobby; without route-scoped `frame-ancestors`, external clinic websites cannot embed `/book/*`.

## Rejected

- Relaxing `frame-ancestors` globally across the hospital SPA: rejected to preserve strict clickjacking protection on authenticated clinical screens.
- Requiring every solo clinic to register a separate Google Cloud OAuth app before taking their first telehealth booking: rejected in favor of a platform-level Google Workspace secret fallback with per-tenant BYO override.
