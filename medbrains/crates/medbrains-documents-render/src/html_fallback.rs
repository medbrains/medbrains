//! Native HTML fallback rendering when no server-side Gotenberg PDF renderer is configured.
//!
//! Standalone offline desktop installations (Windows / macOS) run without Docker or
//! Gotenberg; returning the rendered letterhead HTML lets the client print or Save as PDF
//! through the operating system's native print sheet (`NSPrintOperation` / `WebView2` / browser).

use medbrains_print::paper::{MarginsMm, Paper};
use medbrains_server_core::{error::AppError, middleware::auth::Claims, state::AppState};
use uuid::Uuid;

use crate::{
    RenderRequest, SYSTEM_TEMPLATES, SystemTemplate, begin_render_tx, branding_context,
    error_chain, pdf_client, render_stored, resolve_template, sign_or_mark_draft,
    stamp_signature_qr, templates,
};

/// Rendered document HTML plus its template metadata and page geometry.
pub(crate) struct RenderedDocumentHtml {
    pub(crate) template: &'static SystemTemplate,
    pub(crate) paper: Paper,
    pub(crate) margins: MarginsMm,
    pub(crate) context: serde_json::Value,
    pub(crate) patient_id: Option<Uuid>,
    pub(crate) watermark: &'static str,
    pub(crate) html: String,
}

/// Normalizes an optional watermark string to a known template watermark token.
pub(crate) fn normalize_watermark(watermark: Option<&str>) -> &'static str {
    match watermark {
        Some("draft") => "draft",
        Some("confidential") => "confidential",
        Some("copy") => "copy",
        Some("duplicate") => "duplicate",
        Some("cancelled") => "cancelled",
        _ => "none",
    }
}

/// Resolves template, live data context, letterhead, QR signature, and renders HTML.
pub(crate) async fn render_html_for_source(
    state: &AppState,
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    claims: &Claims,
    template_code: &str,
    source_id: Uuid,
    watermark: Option<&str>,
) -> Result<RenderedDocumentHtml, AppError> {
    let template = SYSTEM_TEMPLATES
        .iter()
        .find(|t| t.code == template_code)
        .ok_or_else(|| AppError::BadRequest(format!("unknown template_code '{template_code}'")))?;
    let (html_template, paper, margins) =
        resolve_template(tx, claims.tenant_id, template_code).await?;
    let (mut context, patient_id) =
        templates::build_context(state, claims, template.code, source_id).await?;
    let watermark = sign_or_mark_draft(&mut context, normalize_watermark(watermark));
    stamp_signature_qr(&mut context)?;
    let generated_at =
        medbrains_print_data::stamp_print_times(tx, &claims.tenant_id, &mut context).await?;
    if let Some(obj) = context.as_object_mut() {
        obj.insert(
            "branding".to_owned(),
            branding_context(tx, claims.tenant_id).await?,
        );
        obj.insert("watermark".to_owned(), serde_json::json!(watermark));
        obj.insert("generated_at".to_owned(), serde_json::json!(generated_at));
    }
    let html = medbrains_print::engine::render_html(&html_template, &context)
        .map_err(|e| AppError::Internal(format!("template render: {}", error_chain(&e))))?;
    Ok(RenderedDocumentHtml {
        template,
        paper,
        margins,
        context,
        patient_id,
        watermark,
        html,
    })
}

/// Renders either a stored Gotenberg PDF or a standalone print-ready HTML fallback payload.
pub(crate) async fn render_document_json(
    state: &AppState,
    claims: &Claims,
    body: &RenderRequest,
) -> Result<serde_json::Value, AppError> {
    if pdf_client(state).is_none() && body.allow_html_fallback {
        let mut tx = begin_render_tx(state, claims).await?;
        let rendered = render_html_for_source(
            state,
            &mut tx,
            claims,
            &body.template_code,
            body.source_id,
            body.watermark.as_deref(),
        )
        .await?;
        tx.commit().await?;
        return Ok(serde_json::json!({
            "mode": "html_fallback",
            "document_output_id": null,
            "file_key": null,
            "download_url": null,
            "html": rendered.html,
            "title": rendered.template.title,
        }));
    }
    let out = render_stored(
        state,
        claims,
        &body.template_code,
        body.source_id,
        body.watermark.as_deref(),
    )
    .await?;
    Ok(serde_json::json!({
        "mode": "pdf",
        "filed_to_mrd": out.filed_to_mrd,
        "document_output_id": out.document_output_id,
        "file_key": out.file_key,
        "download_url": format!("/api/documents/{}/download", out.document_output_id),
    }))
}

#[cfg(test)]
mod tests {
    use super::normalize_watermark;
    use crate::RenderRequest;

    /// Verifies watermark normalization preserves allowed marks and defaults unknown values.
    #[test]
    fn normalizes_known_and_unknown_watermarks() {
        assert_eq!(normalize_watermark(Some("draft")), "draft");
        assert_eq!(normalize_watermark(Some("copy")), "copy");
        assert_eq!(normalize_watermark(Some("unknown")), "none");
        assert_eq!(normalize_watermark(None), "none");
    }

    /// Verifies `allow_html_fallback` defaults to false so legacy 503 contracts stay intact.
    #[test]
    fn render_request_defaults_html_fallback_to_false() -> Result<(), serde_json::Error> {
        let id = uuid::Uuid::nil();
        let legacy: RenderRequest = serde_json::from_value(serde_json::json!({
            "template_code": "invoice_gst",
            "source_id": id,
        }))?;
        assert!(!legacy.allow_html_fallback);
        let fallback: RenderRequest = serde_json::from_value(serde_json::json!({
            "template_code": "invoice_gst",
            "source_id": id,
            "allow_html_fallback": true,
        }))?;
        assert!(fallback.allow_html_fallback);
        Ok(())
    }
}
