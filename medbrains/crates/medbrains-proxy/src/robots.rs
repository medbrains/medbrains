//! Keeps search engines out of hospital sites. Shared by `medbrains-proxy` and `medbrains-front`.
//!
//! A hospital application is a sign-in page and patient records behind it; nothing there belongs
//! in a search index. The web app also ships a `robots.txt` that disallows everything, but a
//! crawler that ignores it, or a page linked from elsewhere, is still told not to index by this
//! header. Only the marketing website is indexed, and no proxy here fronts it.

// Workspace lints deny `unreachable_pub`, so items here are `pub(crate)`, which this lint then dislikes.
#![allow(clippy::redundant_pub_crate)]

use pingora_error::Result;
use pingora_http::ResponseHeader;

/// The `X-Robots-Tag` every proxied hospital response carries.
pub(crate) const NOINDEX: &str = "noindex, nofollow";

/// Tells crawlers not to index the response or follow its links, whatever the upstream said.
pub(crate) fn mark_noindex(resp: &mut ResponseHeader) -> Result<()> {
    resp.insert_header("X-Robots-Tag", NOINDEX)
}

#[cfg(test)]
mod tests {
    use super::{NOINDEX, mark_noindex};
    use pingora_http::ResponseHeader;

    #[test]
    fn a_proxied_response_is_never_indexable() -> anyhow::Result<()> {
        let mut resp = ResponseHeader::build(200, None)?;
        resp.insert_header("X-Robots-Tag", "all")?;
        mark_noindex(&mut resp)?;
        let values: Vec<_> = resp.headers.get_all("x-robots-tag").iter().collect();
        assert_eq!(
            values.len(),
            1,
            "the upstream's value is replaced, not kept beside ours"
        );
        assert_eq!(
            values.first().map(|v| v.as_bytes()),
            Some(NOINDEX.as_bytes())
        );
        Ok(())
    }
}
