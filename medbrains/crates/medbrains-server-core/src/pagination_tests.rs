#![cfg(test)]
//! Unit tests for `(created_at, id)` opaque keyset cursors and over-fetch trimming.

use chrono::{DateTime, TimeZone, Utc};
use uuid::Uuid;

use super::{
    KeysetCursor, KeysetPage, is_chronological_keyset, keyset_select_sql,
    next_cursor_from_overfetch, next_cursor_headers, resolve_keyset_window,
    resolve_keyset_window_with_limits,
};

/// Verify `KeysetCursor` round-trips exact UTC microsecond precision and UUID bytes.
#[test]
fn keyset_cursor_round_trips_microseconds_and_uuid() -> Result<(), &'static str> {
    let ts = DateTime::from_timestamp_micros(1_797_150_123_456_789).ok_or("valid ts")?;
    let id = Uuid::new_v4();
    let cursor = KeysetCursor::new(ts, id);
    let token = cursor.encode();
    assert_eq!(token.len(), 32);
    assert!(
        token
            .bytes()
            .all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'_')
    );
    assert_eq!(KeysetCursor::decode(&token), Ok(cursor));
    Ok(())
}

/// Verify empty, oversized, bad base64, and wrong-length tokens fail validation cleanly.
#[test]
fn keyset_cursor_rejects_malformed_or_oversized_tokens() {
    assert_eq!(KeysetCursor::decode(""), Err("invalid cursor length"));
    assert_eq!(
        KeysetCursor::decode(&"A".repeat(65)),
        Err("invalid cursor length")
    );
    assert_eq!(
        KeysetCursor::decode("not!valid@base64"),
        Err("malformed cursor encoding")
    );
    assert_eq!(
        KeysetCursor::decode("AAAAAAAAAAA"),
        Err("invalid cursor payload size")
    );
}

/// Verify `KeysetPage::build` and `next_cursor_from_overfetch` trim over-fetched pages accurately.
#[test]
fn keyset_page_trims_overfetch_and_emits_cursor_only_when_more_rows_exist()
-> Result<(), &'static str> {
    let t1 = Utc
        .with_ymd_and_hms(2026, 12, 13, 10, 0, 3)
        .single()
        .ok_or("t1")?;
    let t2 = Utc
        .with_ymd_and_hms(2026, 12, 13, 10, 0, 2)
        .single()
        .ok_or("t2")?;
    let t3 = Utc
        .with_ymd_and_hms(2026, 12, 13, 10, 0, 1)
        .single()
        .ok_or("t3")?;
    let (id1, id2, id3) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());

    let page = KeysetPage::build(vec![(t1, id1), (t2, id2), (t3, id3)], 2, |row| *row);
    assert_eq!(page.data, vec![(t1, id1), (t2, id2)]);
    let next = page.next_cursor.ok_or("expected next cursor")?;
    assert_eq!(KeysetCursor::decode(&next), Ok(KeysetCursor::new(t2, id2)));

    let mut exact = vec![(t1, id1), (t2, id2)];
    assert_eq!(next_cursor_from_overfetch(&mut exact, 2, |row| *row), None);
    assert_eq!(exact.len(), 2);

    let mut empty: Vec<(DateTime<Utc>, Uuid)> = Vec::new();
    assert_eq!(next_cursor_from_overfetch(&mut empty, 10, |row| *row), None);
    Ok(())
}

/// Verify `resolve_keyset_window` forces `OFFSET 0` on cursor queries and clamps legacy pages.
#[test]
fn resolve_keyset_window_forces_zero_offset_with_cursor_and_emits_header()
-> Result<(), &'static str> {
    let ts = DateTime::from_timestamp_micros(1_797_150_000_000_000).ok_or("ts")?;
    let cursor = KeysetCursor::new(ts, Uuid::new_v4());
    let token = cursor.encode();

    let with_cursor = resolve_keyset_window(Some(&token), Some(99), Some(25))?;
    assert_eq!(with_cursor.after, Some(cursor));
    assert_eq!(with_cursor.per_page, 25);
    assert_eq!(with_cursor.fetch_limit, 26);
    assert_eq!(with_cursor.offset, 0);

    let legacy = resolve_keyset_window(None, Some(3), Some(500))?;
    assert_eq!(legacy.after, None);
    assert_eq!(legacy.per_page, 200);
    assert_eq!(legacy.offset, 400);

    assert!(resolve_keyset_window(Some("bad!"), None, None).is_err());

    let headers = next_cursor_headers(Some(token.clone()));
    assert_eq!(
        headers.get("x-next-cursor").and_then(|v| v.to_str().ok()),
        Some(token.as_str())
    );
    assert!(next_cursor_headers(None).is_empty());
    Ok(())
}

/// Verify custom page limits, chronological sort guard, and zero-OFFSET SQL generation.
#[test]
fn custom_limits_sort_guard_and_zero_offset_keyset_sql() -> Result<(), &'static str> {
    let ts = DateTime::from_timestamp_micros(1_797_150_000_000_000).ok_or("ts")?;
    let tok = KeysetCursor::new(ts, Uuid::new_v4()).encode();

    let win = resolve_keyset_window_with_limits(None, Some(2), None, 20, 100)?;
    assert_eq!((win.per_page, win.fetch_limit, win.offset), (20, 21, 20));
    let capped = resolve_keyset_window_with_limits(Some(&tok), Some(9), Some(500), 20, 100)?;
    assert_eq!(
        (capped.per_page, capped.fetch_limit, capped.offset),
        (100, 101, 0)
    );

    assert!(is_chronological_keyset(None, None, false));
    assert!(is_chronological_keyset(
        Some("created_at"),
        Some("DESC"),
        true
    ));
    assert!(!is_chronological_keyset(None, Some("asc"), false));
    assert!(!is_chronological_keyset(Some("uhid"), None, false));
    assert!(!is_chronological_keyset(None, None, true));

    let ks = keyset_select_sql(
        "invoices",
        "tenant_id = $1",
        "created_at DESC, id DESC",
        2,
        true,
    );
    assert!(ks.contains("(created_at, id) < ($2, $3)"));
    assert!(ks.contains("LIMIT $4") && !ks.contains("OFFSET"));

    let leg = keyset_select_sql("invoices", "tenant_id = $1", "total_amount ASC", 2, false);
    assert!(leg.contains("ORDER BY total_amount ASC LIMIT $2 OFFSET $3"));
    Ok(())
}
