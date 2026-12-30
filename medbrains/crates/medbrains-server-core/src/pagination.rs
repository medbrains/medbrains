//! Shared server-side pagination — a query extractor + a `{ data, meta }` response.
//!
//! Replaces the hardcoded `LIMIT 5000` list pattern (which silently drops rows past
//! the cap). Endpoints take `?page&limit`, run `LIMIT $lim OFFSET $off` + a `COUNT(*)`,
//! and return `Paginated<T>`. Reuse this everywhere — do not hand-roll per endpoint.

use axum::http::{HeaderMap, HeaderName, HeaderValue};
use base64::{Engine as _, engine::general_purpose::URL_SAFE_NO_PAD};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use uuid::Uuid;

#[cfg(test)]
#[path = "pagination_tests.rs"]
mod pagination_tests;

/// Default page size when the client doesn't ask, and the hard ceiling so a caller
/// can't request an unbounded page.
const DEFAULT_LIMIT: i64 = 50;
const MAX_LIMIT: i64 = 200;

/// `?page=..&limit=..` query params. `#[serde(default)]` so `?` works with no params.
#[derive(Debug, Clone, Copy, Default, Deserialize)]
pub struct Pagination {
    pub page: Option<i64>,
    pub limit: Option<i64>,
}

impl Pagination {
    /// Rows per page, clamped to `[1, MAX_LIMIT]`.
    #[must_use]
    pub fn limit(&self) -> i64 {
        self.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT)
    }

    /// 1-based page number, floored at 1.
    #[must_use]
    pub fn page(&self) -> i64 {
        self.page.unwrap_or(1).max(1)
    }

    /// SQL `OFFSET` for the current page.
    #[must_use]
    pub fn offset(&self) -> i64 {
        (self.page() - 1) * self.limit()
    }
}

#[derive(Debug, Serialize)]
pub struct PageMeta {
    pub total: i64,
    pub page: i64,
    pub limit: i64,
}

/// A page of results plus the totals the client needs to render a pager.
#[derive(Debug, Serialize)]
pub struct Paginated<T> {
    pub data: Vec<T>,
    pub meta: PageMeta,
}

impl<T> Paginated<T> {
    #[must_use]
    pub fn new(data: Vec<T>, total: i64, p: &Pagination) -> Self {
        Self {
            data,
            meta: PageMeta {
                total,
                page: p.page(),
                limit: p.limit(),
            },
        }
    }
}

// ── Cursor / keyset pagination ──────────────────────────────────────────────
//
// Use for HIGH-VOLUME, append-heavy feeds (audit, notifications, activity,
// dispense/result logs) — anything you scroll rather than jump-to-page. Keyset
// (`WHERE id < $after ORDER BY id DESC LIMIT $lim+1`) is O(log n) at any depth,
// stable under concurrent inserts, and — crucially — **cacheable**: "N rows after
// id X" always returns the same rows, so each page is an immutable-ish chunk keyed
// by a stable id (CDN + TanStack Query cache it indefinitely). Offset pagination
// (`Pagination` above) is for review TABLES that want "page 5 of N" + a total.
//
// For time-ordered feeds, order by `(created_at, id)` and keyset on the pair so
// same-timestamp rows don't drop; the cursor is still the row id.

/// `?after=<id>&limit=..` — keyset cursor. `after` = last id seen (None = first page).
#[derive(Debug, Clone, Copy, Default, Deserialize)]
pub struct Cursor {
    pub after: Option<Uuid>,
    pub limit: Option<i64>,
}

impl Cursor {
    /// Rows per page, clamped. Fetch `limit() + 1` to detect a next page.
    #[must_use]
    pub fn limit(&self) -> i64 {
        self.limit.unwrap_or(DEFAULT_LIMIT).clamp(1, MAX_LIMIT)
    }
}

/// A cursor page: the rows plus the cursor for the next page (null = no more).
#[derive(Debug, Serialize)]
pub struct CursorPage<T> {
    pub data: Vec<T>,
    pub next_cursor: Option<Uuid>,
}

impl<T> CursorPage<T> {
    /// Build from an over-fetch: query `LIMIT cursor.limit() + 1`, pass the rows here
    /// with a getter for each row's id. If more than `limit` came back there's a next
    /// page — trim it and expose the last kept row's id as `next_cursor`.
    #[must_use]
    pub fn build(mut rows: Vec<T>, limit: i64, id_of: impl Fn(&T) -> Uuid) -> Self {
        let keep = usize::try_from(limit).unwrap_or(0);
        let next_cursor = if rows.len() > keep {
            rows.truncate(keep);
            rows.last().map(&id_of)
        } else {
            None
        };
        Self {
            data: rows,
            next_cursor,
        }
    }
}

/// Composite `(created_at, id)` keyset cursor for chronological feeds on `UUIDv4` tables.
///
/// Encodes as a 32-character opaque base64url string (`8B big-endian timestamp_micros || 16B uuid`)
/// so `WHERE (created_at, id) < ($ts, $id) ORDER BY created_at DESC, id DESC` runs in `O(log n)`
/// without `OFFSET` scans or row drift under concurrent inserts.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct KeysetCursor {
    pub created_at: DateTime<Utc>,
    pub id: Uuid,
}

impl KeysetCursor {
    /// Maximum accepted raw token length before base64 decoding.
    const MAX_TOKEN_LEN: usize = 64;
    /// Fixed binary payload size: 8-byte UTC micros + 16-byte UUID.
    const RAW_LEN: usize = 24;

    /// Construct a keyset cursor from a row's timestamp and primary key.
    #[must_use]
    pub const fn new(created_at: DateTime<Utc>, id: Uuid) -> Self {
        Self { created_at, id }
    }

    /// Encode `(created_at, id)` into an opaque URL-safe cursor token.
    #[must_use]
    pub fn encode(&self) -> String {
        let mut raw = [0u8; Self::RAW_LEN];
        raw[..8].copy_from_slice(&self.created_at.timestamp_micros().to_be_bytes());
        raw[8..].copy_from_slice(self.id.as_bytes());
        URL_SAFE_NO_PAD.encode(raw)
    }

    /// Decode and validate an opaque cursor token returned by a previous page.
    ///
    /// # Errors
    /// Returns a static reason string when the token is empty, oversized, malformed, or out of range.
    pub fn decode(token: &str) -> Result<Self, &'static str> {
        if token.is_empty() || token.len() > Self::MAX_TOKEN_LEN {
            return Err("invalid cursor length");
        }
        let bytes = URL_SAFE_NO_PAD
            .decode(token)
            .map_err(|_| "malformed cursor encoding")?;
        let raw: [u8; Self::RAW_LEN] = bytes
            .try_into()
            .map_err(|_| "invalid cursor payload size")?;
        let micros = i64::from_be_bytes([
            raw[0], raw[1], raw[2], raw[3], raw[4], raw[5], raw[6], raw[7],
        ]);
        let created_at =
            DateTime::from_timestamp_micros(micros).ok_or("cursor timestamp out of range")?;
        let id = Uuid::from_bytes([
            raw[8], raw[9], raw[10], raw[11], raw[12], raw[13], raw[14], raw[15], raw[16], raw[17],
            raw[18], raw[19], raw[20], raw[21], raw[22], raw[23],
        ]);
        Ok(Self { created_at, id })
    }
}

/// Trim an over-fetched (`limit + 1`) page to `limit` rows and encode the next `KeysetCursor`.
#[must_use]
pub fn next_cursor_from_overfetch<T>(
    rows: &mut Vec<T>,
    limit: i64,
    key_of: impl Fn(&T) -> (DateTime<Utc>, Uuid),
) -> Option<String> {
    let keep = usize::try_from(limit).unwrap_or(0);
    if rows.len() > keep {
        rows.truncate(keep);
        rows.last().map(|row| {
            let (ts, id) = key_of(row);
            KeysetCursor::new(ts, id).encode()
        })
    } else {
        None
    }
}

/// Resolved keyset-or-legacy-offset query window for backwards-compatible endpoints.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct KeysetWindow {
    pub after: Option<KeysetCursor>,
    pub per_page: i64,
    pub fetch_limit: i64,
    pub offset: i64,
}

impl KeysetWindow {
    /// Return `(created_at, id)` cursor bounds ready to bind to SQL `$ts` and `$id` parameters.
    #[must_use]
    pub fn after_parts(&self) -> (Option<DateTime<Utc>>, Option<Uuid>) {
        self.after
            .map_or((None, None), |c| (Some(c.created_at), Some(c.id)))
    }

    /// Trim an over-fetched result vec to `per_page` and build `X-Next-Cursor` headers if more exist.
    #[must_use]
    pub fn finish_headers<T>(
        &self,
        rows: &mut Vec<T>,
        key_of: impl Fn(&T) -> (DateTime<Utc>, Uuid),
    ) -> HeaderMap {
        next_cursor_headers(next_cursor_from_overfetch(rows, self.per_page, key_of))
    }
}

/// Resolve `?after=` keyset pagination (forcing `OFFSET 0`) or fall back to clamped `?page=`.
///
/// # Errors
/// Returns a static error string when `after` is present but invalid.
pub fn resolve_keyset_window(
    after: Option<&str>,
    page: Option<i64>,
    per_page: Option<i64>,
) -> Result<KeysetWindow, &'static str> {
    resolve_keyset_window_with_limits(after, page, per_page, DEFAULT_LIMIT, MAX_LIMIT)
}

/// Resolve `?after=` keyset pagination with custom `(default_limit, max_limit)` bounds.
///
/// # Errors
/// Returns a static error string when `after` is present but invalid.
pub fn resolve_keyset_window_with_limits(
    after: Option<&str>,
    page: Option<i64>,
    per_page: Option<i64>,
    default_limit: i64,
    max_limit: i64,
) -> Result<KeysetWindow, &'static str> {
    let decoded = after.map(KeysetCursor::decode).transpose()?;
    let clamped = per_page.unwrap_or(default_limit).clamp(1, max_limit);
    let offset = if decoded.is_some() {
        0
    } else {
        (page.unwrap_or(1) - 1).max(0) * clamped
    };
    Ok(KeysetWindow {
        after: decoded,
        per_page: clamped,
        fetch_limit: clamped + 1,
        offset,
    })
}

/// True when the request uses chronological `(created_at DESC, id DESC)` ordering compatible with
/// composite `(created_at, id)` keyset cursors.
#[must_use]
pub fn is_chronological_keyset(
    sort: Option<&str>,
    order: Option<&str>,
    ranked_search: bool,
) -> bool {
    let is_desc = order.is_none_or(|o| o.eq_ignore_ascii_case("desc"));
    let is_created = match sort {
        Some("created_at") => true,
        None => !ranked_search,
        Some(_) => false,
    };
    is_desc && is_created
}

/// Build a `SELECT * FROM <table> WHERE <where_clause>` statement using zero-`OFFSET`
/// `(created_at, id) < ($n, $n+1)` keyset filtering when `has_after` is true, or legacy
/// `ORDER BY <order_by> LIMIT $n OFFSET $n+1` otherwise.
#[must_use]
pub fn keyset_select_sql(
    table: &str,
    where_clause: &str,
    order_by: &str,
    bind_idx: usize,
    has_after: bool,
) -> String {
    if has_after {
        format!(
            "SELECT * FROM {table} WHERE {where_clause} \
             AND (created_at, id) < (${bind_idx}, ${}) \
             ORDER BY created_at DESC, id DESC LIMIT ${}",
            bind_idx + 1,
            bind_idx + 2
        )
    } else {
        format!(
            "SELECT * FROM {table} WHERE {where_clause} \
             ORDER BY {order_by} LIMIT ${bind_idx} OFFSET ${}",
            bind_idx + 1
        )
    }
}

/// Build an HTTP `HeaderMap` containing `X-Next-Cursor` when another keyset page exists.
#[must_use]
pub fn next_cursor_headers(next_cursor: Option<String>) -> HeaderMap {
    let mut headers = HeaderMap::new();
    if let Some(token) = next_cursor
        && let Ok(val) = HeaderValue::from_str(&token)
    {
        headers.insert(HeaderName::from_static("x-next-cursor"), val);
    }
    headers
}

/// A `(created_at, id)` keyset page with an opaque `next_cursor` string (`null` on the last page).
#[derive(Debug, Serialize)]
pub struct KeysetPage<T> {
    pub data: Vec<T>,
    pub next_cursor: Option<String>,
}

impl<T> KeysetPage<T> {
    /// Build a `KeysetPage` from an over-fetched (`limit + 1`) query result.
    #[must_use]
    pub fn build(
        mut rows: Vec<T>,
        limit: i64,
        key_of: impl Fn(&T) -> (DateTime<Utc>, Uuid),
    ) -> Self {
        let next_cursor = next_cursor_from_overfetch(&mut rows, limit, key_of);
        Self {
            data: rows,
            next_cursor,
        }
    }
}
