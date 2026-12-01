---
date: 2026-11-30
title: The print engine is not a dependency of server-core
status: decided
area: server
---
## What

`medbrains-server-core` no longer depends on `medbrains-print`. `AppState.gotenberg` is now `Option<state::PdfRenderer>`: the Gotenberg URL and the pooled `reqwest::Client`, nothing else. The two places that render PDFs, `medbrains-documents-render` and the ABDM bundle printer in `medbrains-server`, build a `medbrains_print::gotenberg::GotenbergClient` from it when they need one; both already depended on `medbrains-print`. Step 2 of the "lean server-core" plan, refs #6289.

## Why

Every crate that imports server-core compiled the print engine (tera, qrcode, barcoders) and was rebuilt whenever a template changed, though only five crates print. After the cut 5 workspace crates reach `medbrains-print` instead of 126. The renderer is a URL and an HTTP client, so holding those two is the whole interface; building the client from them costs a `String` and an `Arc` clone per render, and the connection pool is shared as before.

## Rejected

A `PdfRenderer` trait in server-core with the impl wired in `main.rs`, as done for S3: the trait would need the print crate's `Paper`, `MarginsMm` and `PrintError` types or a second copy of them, and there is only one renderer to put behind it. Moving `GotenbergClient` into server-core: it would drag the paper types with it and split the print crate in two.
