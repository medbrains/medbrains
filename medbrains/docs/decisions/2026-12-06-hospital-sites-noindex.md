---
date: 2026-12-06
title: Hospital sites are never indexed; only the marketing website is
status: decided
area: security
---

## What

The web app ships `public/robots.txt` with `User-agent: *` and `Disallow: /`, and no sitemap.
Vite copies it into the build, and the server's `ServeDir` serves a file that exists before its
`index.html` fallback, so `/robots.txt` returns the real file instead of the SPA shell.

`medbrains-proxy` and `medbrains-front` add `X-Robots-Tag: noindex, nofollow` to every response
they proxy, replacing any value the upstream sent. Both use one helper, `src/robots.rs`. The
header applies to every route, passthrough routes included; there is no per-route switch.

The marketing website (`website/`, `www.medbrains.in`) is a separate project and keeps its own
robots file and sitemap.

## Why

Live hospital sites answered `/robots.txt` with the SPA's `index.html`, which a crawler reads as
no rules at all, so sign-in pages could be indexed. One install (`app.medbrains.in`, behind an
older Caddy on a shared machine whose configuration is not in this repository) served the
marketing site's robots file, `Allow: /` and its sitemap; that host needs its Caddy fixed by hand.
`robots.txt` is advice a crawler may skip, and it does not stop a page linked from elsewhere from
being indexed; the header does both, and the edge is the one place every response passes.

## Rejected

- `robots.txt` alone: ignored by some crawlers, and it does not remove a page linked elsewhere.
- A `<meta name="robots">` tag in `index.html`: covers only the HTML shell, not API responses,
  files or passthrough applications.
- A per-route option to switch the header off: no proxy here fronts the marketing website, so
  the switch would have no user. Add it the day one does.
- Serving `robots.txt` from a handler in `medbrains-server`: a static file needs no code.
