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

/// Formats the JSON payload for a standalone HTML print-fallback response.
pub(crate) fn html_fallback_payload(html: String, title: &str) -> serde_json::Value {
    serde_json::json!({
        "mode": "html_fallback",
        "document_output_id": null,
        "file_key": null,
        "download_url": null,
        "html": html,
        "title": title,
    })
}

/// Formats the JSON payload for a stored Gotenberg PDF render response.
pub(crate) fn pdf_render_payload(
    filed_to_mrd: bool,
    document_output_id: Uuid,
    file_key: String,
) -> serde_json::Value {
    serde_json::json!({
        "mode": "pdf",
        "filed_to_mrd": filed_to_mrd,
        "document_output_id": document_output_id,
        "file_key": file_key,
        "download_url": format!("/api/documents/{document_output_id}/download"),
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
        return Ok(html_fallback_payload(
            rendered.html,
            rendered.template.title,
        ));
    }
    let out = render_stored(
        state,
        claims,
        &body.template_code,
        body.source_id,
        body.watermark.as_deref(),
    )
    .await?;
    Ok(pdf_render_payload(
        out.filed_to_mrd,
        out.document_output_id,
        out.file_key,
    ))
}
