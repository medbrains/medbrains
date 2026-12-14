//! Coalesces split HTTP/2 `cookie` headers before forwarding upstream. Shared by
//! `medbrains-proxy` and `medbrains-front`.
//!
//! Per RFC 9113 §8.2.3, HTTP/2 clients may split cookies across separate `cookie` header frames
//! for HPACK compression. Before forwarding into an HTTP/1.1 upstream, those fields MUST be joined
//! with `"; "` into a single `Cookie` header so upstream readers never drop later cookies.

// Workspace lints deny `unreachable_pub`, so items here are `pub(crate)`, which this lint then dislikes.
#![allow(clippy::redundant_pub_crate)]

use pingora_error::Result;
use pingora_http::RequestHeader;

/// Joins multiple `cookie` request headers with `"; "` into one `Cookie` header per RFC 9113 §8.2.3.
///
/// Zero or one `cookie` header is left untouched without allocating.
pub(crate) fn coalesce_cookie_headers(req: &mut RequestHeader) -> Result<()> {
    let mut values = req.headers.get_all("cookie").iter();
    let Some(first) = values.next() else {
        return Ok(());
    };
    let Some(second) = values.next() else {
        return Ok(());
    };

    let mut joined = String::new();
    for value in [first, second].into_iter().chain(values) {
        let Ok(part) = value.to_str() else {
            continue;
        };
        let part = part.trim();
        if part.is_empty() {
            continue;
        }
        if !joined.is_empty() {
            joined.push_str("; ");
        }
        joined.push_str(part);
    }

    req.remove_header("cookie");
    if !joined.is_empty() {
        req.insert_header("Cookie", joined)?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::coalesce_cookie_headers;
    use pingora_http::RequestHeader;

    /// Three separate HTTP/2 `cookie` frames must be joined with `"; "` into one `Cookie` header.
    #[test]
    fn coalesces_split_http2_cookie_headers_with_semicolon_space() -> anyhow::Result<()> {
        let mut req = RequestHeader::build("GET", b"/api/auth/me", None)?;
        req.append_header("cookie", "refresh_token=r")?;
        req.append_header("cookie", "access_token=a")?;
        req.append_header("cookie", "csrf_token=c")?;

        coalesce_cookie_headers(&mut req)?;

        let values: Vec<_> = req.headers.get_all("cookie").iter().collect();
        assert_eq!(values.len(), 1);
        assert_eq!(
            values[0].to_str()?,
            "refresh_token=r; access_token=a; csrf_token=c"
        );
        Ok(())
    }

    /// A single `cookie` header must pass through unchanged.
    #[test]
    fn preserves_single_cookie_header_untouched() -> anyhow::Result<()> {
        let mut req = RequestHeader::build("GET", b"/api/auth/me", None)?;
        req.append_header("cookie", "access_token=a; csrf_token=c")?;

        coalesce_cookie_headers(&mut req)?;

        let values: Vec<_> = req.headers.get_all("cookie").iter().collect();
        assert_eq!(values.len(), 1);
        assert_eq!(values[0].to_str()?, "access_token=a; csrf_token=c");
        Ok(())
    }

    /// A request with no `cookie` header must remain without one.
    #[test]
    fn leaves_request_without_cookie_headers_untouched() -> anyhow::Result<()> {
        let mut req = RequestHeader::build("GET", b"/api/health", None)?;

        coalesce_cookie_headers(&mut req)?;

        assert_eq!(req.headers.get_all("cookie").iter().count(), 0);
        Ok(())
    }

    /// Empty or non-UTF-8 `cookie` frames are skipped while valid frames are still joined.
    #[test]
    fn skips_empty_and_non_utf8_cookie_frames_when_coalescing() -> anyhow::Result<()> {
        let mut req = RequestHeader::build("GET", b"/api/auth/me", None)?;
        req.append_header("cookie", "   ")?;
        req.append_header("cookie", vec![0xff, 0xfe])?;
        req.append_header("cookie", "access_token=a")?;
        req.append_header("cookie", "csrf_token=c")?;

        coalesce_cookie_headers(&mut req)?;

        let values: Vec<_> = req.headers.get_all("cookie").iter().collect();
        assert_eq!(values.len(), 1);
        assert_eq!(values[0].to_str()?, "access_token=a; csrf_token=c");
        Ok(())
    }
}
