//! Route-scoped framing headers for the embeddable `/book/*` widget.
//!
//! Allows `EasyBook` / `DocTalk` iframes on HTTPS clinic websites while keeping
//! every other hospital route locked to `frame-ancestors 'none'` and `SAMEORIGIN`.

use axum::{
    extract::Request,
    http::{HeaderName, HeaderValue},
    middleware::Next,
    response::Response,
};

const EMBED_FRAME_ANCESTORS: &str = "frame-ancestors https: http://localhost:* http://127.0.0.1:*";

/// Returns `true` when the request path belongs to the embeddable public booking widget.
pub fn is_embeddable_booking_path(path: &str) -> bool {
    path == "/book" || path.starts_with("/book/")
}

/// Rewrites `frame-ancestors 'none'` inside an existing CSP header to allow HTTPS embeds.
pub fn relax_frame_ancestors(csp: &str) -> String {
    csp.replace("frame-ancestors 'none'", EMBED_FRAME_ANCESTORS)
}

/// Middleware that relaxes clickjacking headers strictly for `/book` and `/book/*`.
pub async fn allow_public_booking_embed(req: Request, next: Next) -> Response {
    let embeddable = is_embeddable_booking_path(req.uri().path());
    let mut resp = next.run(req).await;
    if !embeddable {
        return resp;
    }
    resp.headers_mut()
        .remove(HeaderName::from_static("x-frame-options"));
    let csp_name = HeaderName::from_static("content-security-policy");
    if let Some(existing) = resp.headers().get(&csp_name).and_then(|v| v.to_str().ok()) {
        let updated = relax_frame_ancestors(existing);
        if let Ok(val) = HeaderValue::from_str(&updated) {
            resp.headers_mut().insert(csp_name, val);
        }
    }
    resp
}

#[cfg(test)]
mod tests {
    use super::{is_embeddable_booking_path, relax_frame_ancestors};

    #[test]
    fn matches_only_public_booking_paths() {
        assert!(is_embeddable_booking_path("/book"));
        assert!(is_embeddable_booking_path("/book/DEFAULT"));
        assert!(is_embeddable_booking_path("/book/city-care"));
        assert!(!is_embeddable_booking_path("/books"));
        assert!(!is_embeddable_booking_path("/opd"));
        assert!(!is_embeddable_booking_path("/api/public/appointments/book"));
    }

    #[test]
    fn rewrites_only_frame_ancestors_directive() {
        let orig = "default-src 'self'; object-src 'none'; frame-ancestors 'none'; base-uri 'self'";
        let next = relax_frame_ancestors(orig);
        assert!(next.contains("frame-ancestors https: http://localhost:* http://127.0.0.1:*"));
        assert!(next.contains("object-src 'none'"));
        assert!(!next.contains("frame-ancestors 'none'"));
    }
}
