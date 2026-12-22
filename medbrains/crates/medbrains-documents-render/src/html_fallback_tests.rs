#![cfg(test)]
//! Unit tests for native HTML print-fallback helpers and `RenderRequest` defaults.

use super::html_fallback::{html_fallback_payload, normalize_watermark, pdf_render_payload};
use crate::RenderRequest;

/// Verifies watermark normalization preserves allowed marks and defaults unknown values.
#[test]
fn normalizes_known_and_unknown_watermarks() {
    for mark in ["draft", "confidential", "copy", "duplicate", "cancelled"] {
        assert_eq!(normalize_watermark(Some(mark)), mark);
    }
    assert_eq!(normalize_watermark(Some("unknown")), "none");
    assert_eq!(normalize_watermark(None), "none");
}

/// Verifies HTML fallback and stored PDF response payloads expose expected JSON contracts.
#[test]
fn builds_html_fallback_and_pdf_payloads() {
    let html_json = html_fallback_payload("<html>ok</html>".to_owned(), "Invoice");
    assert_eq!(html_json["mode"], "html_fallback");
    assert_eq!(html_json["html"], "<html>ok</html>");
    assert!(html_json["document_output_id"].is_null());
    let id = uuid::Uuid::nil();
    let pdf_json = pdf_render_payload(true, id, "t/doc.pdf".to_owned());
    assert_eq!(pdf_json["mode"], "pdf");
    assert_eq!(pdf_json["filed_to_mrd"], true);
    assert_eq!(
        pdf_json["download_url"],
        format!("/api/documents/{id}/download")
    );
}

/// Verifies `allow_html_fallback` defaults to false so legacy 503 contracts stay intact.
#[test]
fn render_request_defaults_html_fallback_to_false() -> Result<(), serde_json::Error> {
    let id = uuid::Uuid::nil();
    let legacy: RenderRequest = serde_json::from_value(serde_json::json!({
        "template_code": "invoice_gst", "source_id": id,
    }))?;
    assert!(!legacy.allow_html_fallback);
    let fallback: RenderRequest = serde_json::from_value(serde_json::json!({
        "template_code": "invoice_gst", "source_id": id, "allow_html_fallback": true,
    }))?;
    assert!(fallback.allow_html_fallback);
    Ok(())
}
