---
date: 2026-12-14
title: "Failure: HTTP/2 split Cookie headers caused 401 on /api/auth/me"
status: decided
area: proxy-auth
---

## What
1. Added `coalesce_cookie_headers` in `medbrains-proxy` (`src/cookies.rs`) and called it in both `medbrains-proxy` (`src/main.rs::upstream_request_filter`) and `medbrains-front` (`src/front/site.rs::upstream_request_filter`) to join multiple HTTP/2 `cookie` header fields with `"; "` into a single `Cookie` header before forwarding to HTTP/1.1 upstreams (RFC 9113 §8.2.3).
2. Added `cookie_from_headers` in `medbrains-server-core` (`src/middleware/auth.rs`) iterating `headers.get_all(COOKIE)` and switched `auth_middleware`, `csrf_middleware`, and `medbrains-notifications` (`notifications_ws_handler`) to use it instead of single-header `.get(COOKIE)`.

## Why
After enabling HTTP/2 on `medbrains-proxy`, browsers split cookies across separate HTTP/2 `cookie:` header frames (`cookie: refresh_token=...`, `cookie: access_token=...`, `cookie: csrf_token=...`). Pingora forwarded those separate headers to HTTP/1.1 `medbrains-server` without coalescing them, and `medbrains-server-core` / `medbrains-notifications` only inspected the first `Cookie:` header via `.get(COOKIE)`. Whenever `refresh_token` arrived before `access_token` or `csrf_token`, `/api/auth/me` returned 401 and cookie-authenticated mutations failed CSRF validation, breaking production login on Rishi Hospital. Fixing both the proxy (RFC 9113 §8.2.3 compliance) and the server middleware (defense-in-depth for any direct HTTP/2 or multi-header caller) prevents recurrence.

## Rejected
- Disabling HTTP/2 on `medbrains-proxy`: sacrifices HTTP/2 multiplexing and header compression instead of fixing RFC 9113 §8.2.3 compliance.
- Fixing only the proxy or only the server: fixing only the proxy leaves server middleware fragile if fronted by another proxy or direct HTTP/2 listener; fixing only the server leaves `medbrains-proxy` non-compliant with RFC 9113 §8.2.3 for HTTP/1.1 upstreams and passthrough apps.
