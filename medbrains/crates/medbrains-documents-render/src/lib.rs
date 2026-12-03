//! Server-side document rendering API (epic #267).
//!
//! POST /api/documents/render — bind live data into an HTML template
//! (Tera), render to PDF via Gotenberg, store to S3, record in
//! `document_outputs`, return a presigned download URL. Tenant rows in
//! `document_templates` override the built-in system templates.

use axum::routing::{get, post, put};
use axum::{
    Extension, Json,
    extract::{Path, State},
    http::header,
    response::IntoResponse,
};
use medbrains_print::paper::{MarginsMm, Paper};
use serde::Deserialize;
use sha2::{Digest, Sha256};
use uuid::Uuid;

use medbrains_core::permissions;
use medbrains_server_core::{
    error::AppError, middleware::auth::Claims, middleware::authorization::require_permission,
    state::AppState,
};

pub mod delivery;
pub mod sources;
mod templates;
pub(crate) use templates::{SYSTEM_TEMPLATES, SystemTemplate, error_chain};

#[derive(Debug, Deserialize)]
pub struct RenderRequest {
    pub template_code: String,
    pub source_id: Uuid,
    pub watermark: Option<String>,
}

/// The Gotenberg client for the configured renderer, or `None` when
/// `GOTENBERG_URL` is unset. Built here, not in `AppState`, so the print
/// engine stays out of server-core.
#[must_use]
pub fn pdf_client(state: &AppState) -> Option<medbrains_print::gotenberg::GotenbergClient> {
    let r = state.gotenberg.as_ref()?;
    Some(medbrains_print::gotenberg::GotenbergClient::new(
        &r.url,
        r.http.clone(),
    ))
}

/// The Gotenberg client for the configured renderer; 503 when none is set.
fn renderer(state: &AppState) -> Result<medbrains_print::gotenberg::GotenbergClient, AppError> {
    pdf_client(state).ok_or_else(|| {
        AppError::ServiceUnavailable(
            "PDF rendering is not configured (GOTENBERG_URL unset)".to_owned(),
        )
    })
}

/// Resolve template HTML + geometry: tenant override from
/// `document_templates` (body_layout.html) else the built-in.
async fn resolve_template(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: Uuid,
    code: &str,
) -> Result<(String, Paper, MarginsMm), AppError> {
    let builtin = SYSTEM_TEMPLATES
        .iter()
        .find(|t| t.code == code)
        .ok_or_else(|| AppError::BadRequest(format!("unknown template_code '{code}'")))?;

    let tenant_override: Option<serde_json::Value> = sqlx::query_scalar(
        "SELECT body_layout FROM document_templates \
         WHERE tenant_id = $1 AND code = $2 AND is_active = true \
         ORDER BY updated_at DESC LIMIT 1",
    )
    .bind(tenant_id)
    .bind(code)
    .fetch_optional(&mut **tx)
    .await?;

    let html = tenant_override
        .as_ref()
        .and_then(|v| v.get("html"))
        .and_then(serde_json::Value::as_str)
        .map_or_else(|| builtin.html.to_owned(), str::to_owned);

    Ok((html, builtin.paper, builtin.margins))
}

/// Tenant branding for the letterhead: the hospital's name, full address,
/// phone, registration and uploaded emblem (the same row the OPD card prints
/// from), overlaid with the letterhead print-template settings. Public so the
/// ABDM HIP prints a shared record's PDF on the hospital's own letterhead.
///
/// # Errors
/// `NotFound` when the tenant is missing; a database fault.
pub async fn branding_context(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: Uuid,
) -> Result<serde_json::Value, AppError> {
    let hospital = medbrains_print_data::opd_card::hospital_row(&mut **tx, tenant_id).await?;
    let letterhead: Option<serde_json::Value> = sqlx::query_scalar(
        "SELECT value FROM tenant_settings \
         WHERE tenant_id = $1 AND category = 'print_templates' AND key = 'letterhead'",
    )
    .bind(tenant_id)
    .fetch_optional(&mut **tx)
    .await?;
    Ok(letterhead_branding(&hospital, letterhead))
}

/// The letterhead context from the hospital's row and its letterhead
/// settings. A value the letterhead sets wins, but a null one does not blank
/// the hospital's own; `show_logo: false` drops the emblem.
fn letterhead_branding(
    hospital: &medbrains_print_data::opd_card::HospitalRow,
    letterhead: Option<serde_json::Value>,
) -> serde_json::Value {
    let mut branding = serde_json::json!({
        "hospital_name": hospital.name,
        "address": hospital.address,
        "phone": hospital.phone,
        "registration_no": hospital.registration_no,
        "logo_url": hospital.logo_url,
    });
    let Some(obj) = branding.as_object_mut() else {
        return branding;
    };
    if let Some(serde_json::Value::Object(extra)) = letterhead {
        for (k, v) in extra.into_iter().filter(|(_, v)| !v.is_null()) {
            obj.insert(k, v);
        }
    }
    if obj.get("show_logo") == Some(&serde_json::Value::Bool(false)) {
        obj.remove("logo_url");
    }
    branding
}

/// Allocate a document number and persist the output row.
#[allow(clippy::too_many_arguments)]
async fn record_output(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    claims: &Claims,
    template: &SystemTemplate,
    source_id: Uuid,
    patient_id: Option<Uuid>,
    file_key: &str,
    pdf: &[u8],
    context: &serde_json::Value,
    watermark: &str,
) -> Result<Uuid, AppError> {
    let today = chrono::Utc::now().format("%Y%m%d").to_string();
    let prefix = template.number_prefix;
    let day_count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*)::bigint FROM document_outputs \
         WHERE tenant_id = $1 AND document_number LIKE $2 || '-' || $3 || '-%'",
    )
    .bind(claims.tenant_id)
    .bind(prefix)
    .bind(&today)
    .fetch_one(&mut **tx)
    .await?;
    let document_number = format!("{prefix}-{today}-{:04}", day_count + 1);

    let mut hasher = Sha256::new();
    hasher.update(pdf);
    let document_hash = hex::encode(hasher.finalize());

    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO document_outputs ( \
           tenant_id, module_code, source_table, source_id, patient_id, \
           document_number, title, category, status, file_url, file_size_bytes, \
           mime_type, page_count, watermark, context_snapshot, document_hash, generated_by, \
           template_code) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, \
           'custom'::document_template_category, 'generated'::document_output_status, \
           $8, $9, 'application/pdf', NULL, $10::watermark_type, $11, $12, $13, $14) \
         RETURNING id",
    )
    .bind(claims.tenant_id)
    .bind(template.module_code)
    .bind(template.source_table)
    .bind(source_id)
    .bind(patient_id)
    .bind(&document_number)
    .bind(template.title)
    .bind(file_key)
    .bind(i64::try_from(pdf.len()).unwrap_or(0))
    .bind(watermark)
    .bind(context)
    .bind(&document_hash)
    .bind(claims.sub)
    .bind(template.code)
    .fetch_one(&mut **tx)
    .await?;

    Ok(id)
}

/// A PDF rendered from a built-in template and stored as a document output.
#[derive(Debug)]
pub struct StoredPdf {
    pub document_output_id: Uuid,
    pub file_key: String,
    pub title: &'static str,
    pub pdf: Vec<u8>,
    pub filed_to_mrd: bool,
}

/// Render `template_code` for `source_id` as `claims` — the template's
/// print-data handler checks their permission and access — through
/// Gotenberg, store the PDF and record it in `document_outputs`.
///
/// # Errors
/// 503 when Gotenberg is unset or cannot render; the print-data handler's
/// own 400/403/404; 400 for an unknown template.
pub async fn render_stored(
    state: &AppState,
    claims: &Claims,
    template_code: &str,
    source_id: Uuid,
    watermark: Option<&str>,
) -> Result<StoredPdf, AppError> {
    let gotenberg = renderer(state)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let template = SYSTEM_TEMPLATES
        .iter()
        .find(|t| t.code == template_code)
        .ok_or_else(|| AppError::BadRequest(format!("unknown template_code '{template_code}'")))?;
    let (html_template, paper, margins) =
        resolve_template(&mut tx, claims.tenant_id, template_code).await?;

    // Bind live data — context builders reuse the print_data fetchers.
    let (mut context, patient_id) =
        templates::build_context(state, claims, template.code, source_id).await?;

    let watermark = watermark
        .filter(|w| {
            matches!(
                *w,
                "none" | "draft" | "confidential" | "copy" | "duplicate" | "cancelled"
            )
        })
        .unwrap_or("none");
    let watermark = sign_or_mark_draft(&mut context, watermark);
    stamp_signature_qr(&mut context)?;
    // The hospital's local time on the signatures and the footer, never UTC.
    let generated_at =
        medbrains_print_data::stamp_print_times(&mut tx, &claims.tenant_id, &mut context).await?;

    if let Some(obj) = context.as_object_mut() {
        obj.insert(
            "branding".to_owned(),
            branding_context(&mut tx, claims.tenant_id).await?,
        );
        obj.insert("watermark".to_owned(), serde_json::json!(watermark));
        obj.insert("generated_at".to_owned(), serde_json::json!(generated_at));
    }

    let html = medbrains_print::engine::render_html(&html_template, &context)
        .map_err(|e| AppError::Internal(format!("template render: {}", error_chain(&e))))?;
    let pdf = gotenberg
        .html_to_pdf(&html, paper, margins)
        .await
        .map_err(|e| AppError::ServiceUnavailable(format!("pdf render: {e}")))?;

    let month = chrono::Utc::now().format("%Y-%m").to_string();
    let file_key = format!(
        "{}/documents/{month}/{}/{}.pdf",
        claims.tenant_id,
        Uuid::new_v4(),
        template.code
    );
    state
        .documents_store
        .put(&file_key, pdf.clone(), Some("application/pdf"))
        .await
        .map_err(|e| AppError::Internal(format!("document store: {e}")))?;

    let document_output_id = record_output(
        &mut tx, claims, template, source_id, patient_id, &file_key, &pdf, &context, watermark,
    )
    .await?;
    // A brick may file its print as it is made (the case sheet goes to MRD).
    let filed_to_mrd = match sources::find(template.code).and_then(|s| s.on_stored) {
        Some(file) => file(&mut tx, claims.tenant_id, source_id, document_output_id).await?,
        None => false,
    };
    tx.commit().await?;

    Ok(StoredPdf {
        document_output_id,
        file_key,
        title: template.title,
        pdf,
        filed_to_mrd,
    })
}

/// POST /api/documents/render
pub async fn render_document(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<RenderRequest>,
) -> Result<Json<serde_json::Value>, AppError> {
    require_permission(&claims, permissions::patients::VIEW)?;
    let out = render_stored(
        &state,
        &claims,
        &body.template_code,
        body.source_id,
        body.watermark.as_deref(),
    )
    .await?;
    Ok(Json(serde_json::json!({
        "filed_to_mrd": out.filed_to_mrd,
        "document_output_id": out.document_output_id,
        "file_key": out.file_key,
        "download_url": format!("/api/documents/{}/download", out.document_output_id),
    })))
}

/// GET /api/documents/{id}/download — stream the stored PDF through
/// the authenticated API (uniform across storage backends; every PHI
/// download passes auth + tenant scoping + the audit middleware).
pub async fn download_document(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(id): Path<Uuid>,
) -> Result<impl IntoResponse, AppError> {
    let mut conn = medbrains_db::pool::tenant_conn(&state.db, &claims.tenant_id).await?;
    require_permission(&claims, permissions::patients::VIEW)?;

    let row: Option<(String, Option<String>, String)> = sqlx::query_as(
        "SELECT file_url, mime_type, document_number FROM document_outputs          WHERE id = $1 AND tenant_id = $2 AND file_url IS NOT NULL            AND status <> 'voided'::document_output_status",
    )
    .bind(id)
    .bind(claims.tenant_id)
    .fetch_optional(&mut *conn)
    .await?;
    let Some((file_key, mime_type, document_number)) = row else {
        return Err(AppError::NotFound);
    };

    let bytes = state
        .documents_store
        .get(&file_key)
        .await
        .map_err(|e| AppError::Internal(format!("document fetch: {e}")))?;

    Ok((
        [
            (
                header::CONTENT_TYPE,
                mime_type.unwrap_or_else(|| "application/pdf".to_owned()),
            ),
            (
                header::CONTENT_DISPOSITION,
                format!("inline; filename=\"{document_number}.pdf\""),
            ),
        ],
        bytes,
    ))
}

/// A clinical document carries the list of its signatures. The first one
/// is printed in the page's signature block; a document whose list is empty
/// is unsigned and prints as a DRAFT, unless the caller asked for a stronger
/// mark (cancelled, duplicate, ...). Documents with no signature list (bills,
/// labels) are left alone.
fn sign_or_mark_draft<'a>(context: &mut serde_json::Value, watermark: &'a str) -> &'a str {
    let Some(obj) = context.as_object_mut() else {
        return watermark;
    };
    let first = match obj.get("signatures").and_then(serde_json::Value::as_array) {
        None => return watermark,
        Some(list) => list.first().cloned(),
    };
    match first {
        Some(signature) => {
            obj.entry("signature").or_insert(signature);
            watermark
        }
        None if watermark == "none" => "draft",
        None => watermark,
    }
}

/// Put the signature block's QR to the public check page on the context.
///
/// A document's signatures sit at the top (`signatures`) or inside its one
/// data object (`{"discharge": {..., "signatures": [...]}}`). The first is the
/// page's signature block either way, and its `verify_url`, when it has one,
/// is drawn as `signature.verify_qr_svg`. Reuses the bill's QR drawing.
fn stamp_signature_qr(context: &mut serde_json::Value) -> Result<(), AppError> {
    let Some(obj) = context.as_object_mut() else {
        return Ok(());
    };
    if !obj.contains_key("signature") {
        let nested = obj
            .values()
            .find_map(|v| v.get("signatures")?.as_array()?.first().cloned());
        if let Some(first) = nested {
            obj.insert("signature".to_owned(), first);
        }
    }
    let Some(signature) = obj
        .get_mut("signature")
        .and_then(serde_json::Value::as_object_mut)
    else {
        return Ok(());
    };
    let Some(url) = signature
        .get("verify_url")
        .and_then(serde_json::Value::as_str)
    else {
        return Ok(());
    };
    let svg = medbrains_print::codes::qr_svg(url)
        .map_err(|e| AppError::Internal(format!("signature qr: {e}")))?;
    signature.insert("verify_qr_svg".to_owned(), serde_json::json!(svg));
    Ok(())
}

/// GET /api/documents/templates/{code}/preview — render the template
/// against its bundled sample context; PDF inline for the editor.
pub async fn preview_template(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(code): Path<String>,
) -> Result<impl IntoResponse, AppError> {
    require_permission(&claims, permissions::admin::settings::general::MANAGE)?;
    let gotenberg = renderer(&state)?;

    let template = SYSTEM_TEMPLATES
        .iter()
        .find(|t| t.code == code)
        .ok_or_else(|| AppError::BadRequest(format!("unknown template_code '{code}'")))?;
    let sample = template.sample_context;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;
    let (html_template, paper, margins) =
        resolve_template(&mut tx, claims.tenant_id, &code).await?;
    let mut context: serde_json::Value =
        serde_json::from_str(sample).map_err(|e| AppError::Internal(e.to_string()))?;
    if let Some(obj) = context.as_object_mut() {
        obj.insert(
            "branding".to_owned(),
            branding_context(&mut tx, claims.tenant_id).await?,
        );
    }
    tx.commit().await?;

    let html = medbrains_print::engine::render_html(&html_template, &context)
        .map_err(|e| AppError::Internal(format!("template render: {}", error_chain(&e))))?;
    let pdf = gotenberg
        .html_to_pdf(&html, paper, margins)
        .await
        .map_err(|e| AppError::ServiceUnavailable(format!("pdf render: {e}")))?;
    let _ = template;

    Ok((
        [
            (header::CONTENT_TYPE, "application/pdf".to_owned()),
            (
                header::CONTENT_DISPOSITION,
                format!("inline; filename=\"{code}-preview.pdf\""),
            ),
        ],
        pdf,
    ))
}

#[derive(Debug, Deserialize)]
pub struct QueuePrintRequest {
    pub printer_id: Option<Uuid>,
    #[serde(default = "default_copies")]
    pub copies: i32,
}

const fn default_copies() -> i32 {
    1
}

/// POST /api/documents/{id}/queue-print — hand a rendered document to
/// the print queue (consumed by the print daemon, story #221).
pub async fn queue_print(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(id): Path<Uuid>,
    Json(body): Json<QueuePrintRequest>,
) -> Result<Json<serde_json::Value>, AppError> {
    require_permission(&claims, permissions::patients::VIEW)?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    let template_code: Option<Option<String>> = sqlx::query_scalar(
        "SELECT template_code FROM document_outputs WHERE id = $1 AND tenant_id = $2",
    )
    .bind(id)
    .bind(claims.tenant_id)
    .fetch_optional(&mut *tx)
    .await?;
    let template_code = template_code.ok_or(AppError::NotFound)?.unwrap_or_default();
    let printer = delivery::route(&mut tx, &claims, &template_code, body.printer_id).await?;

    let job_id: Uuid = sqlx::query_scalar(
        "INSERT INTO print_jobs (tenant_id, document_output_id, printer_id, copies, submitted_by) \
         VALUES ($1, $2, $3, $4, $5) RETURNING id",
    )
    .bind(claims.tenant_id)
    .bind(id)
    .bind(printer.id)
    .bind(body.copies.clamp(1, 10))
    .bind(claims.sub)
    .fetch_one(&mut *tx)
    .await?;
    tx.commit().await?;

    Ok(Json(serde_json::json!({
        "print_job_id": job_id, "status": "queued", "printer_name": printer.name,
    })))
}

// ── Template management (admin) ─────────────────────────────

/// GET /api/documents/templates — built-in registry + override flags.
pub async fn list_templates(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<serde_json::Value>, AppError> {
    let mut conn = medbrains_db::pool::tenant_conn(&state.db, &claims.tenant_id).await?;
    require_permission(&claims, permissions::admin::settings::general::MANAGE)?;

    let overridden: Vec<String> = sqlx::query_scalar(
        "SELECT code FROM document_templates WHERE tenant_id = $1 AND is_active = true",
    )
    .bind(claims.tenant_id)
    .fetch_all(&mut *conn)
    .await?;

    let templates: Vec<serde_json::Value> = SYSTEM_TEMPLATES
        .iter()
        .map(|t| {
            let (w, h) = t.paper.size_mm();
            serde_json::json!({
                "code": t.code,
                "title": t.title,
                "module_code": t.module_code,
                "paper_mm": { "width": w, "height": h },
                "has_override": overridden.iter().any(|c| c == t.code),
                "default_html": t.html,
            })
        })
        .collect();

    Ok(Json(serde_json::json!({ "templates": templates })))
}

#[derive(Debug, Deserialize)]
pub struct SaveTemplateRequest {
    /// Tera HTML override. Null/empty clears the override (back to built-in).
    pub html: Option<String>,
}

/// PUT /api/documents/templates/{code} — save or clear a tenant override.
pub async fn save_template(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(code): Path<String>,
    Json(body): Json<SaveTemplateRequest>,
) -> Result<Json<serde_json::Value>, AppError> {
    require_permission(&claims, permissions::admin::settings::general::MANAGE)?;
    let builtin = SYSTEM_TEMPLATES
        .iter()
        .find(|t| t.code == code)
        .ok_or_else(|| AppError::BadRequest(format!("unknown template_code '{code}'")))?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_full_context(&mut tx, &claims.tenant_id, &claims.department_ids)
        .await?;

    match body
        .html
        .as_deref()
        .map(str::trim)
        .filter(|h| !h.is_empty())
    {
        Some(html) => {
            // Validate before saving — a broken template must never
            // reach render time.
            medbrains_print::engine::render_html(
                html,
                &serde_json::from_str(builtin.sample_context)
                    .map_err(|e| AppError::Internal(e.to_string()))?,
            )
            .map_err(|e| AppError::BadRequest(format!("template does not compile: {e}")))?;

            sqlx::query(
                "INSERT INTO document_templates \
                   (tenant_id, code, name, module_code, body_layout, created_by) \
                 VALUES ($1, $2, $3, $4, jsonb_build_object('html', $5::text), $6) \
                 ON CONFLICT (tenant_id, code) DO UPDATE SET deleted_at = NULL, deleted_by = NULL, delete_reason = NULL, \
                   body_layout = jsonb_build_object('html', $5::text), \
                   version = document_templates.version + 1, \
                   is_active = true, updated_at = now()",
            )
            .bind(claims.tenant_id)
            .bind(&code)
            .bind(builtin.title)
            .bind(builtin.module_code)
            .bind(html)
            .bind(claims.sub)
            .execute(&mut *tx)
            .await?;
        }
        None => {
            sqlx::query(
                "UPDATE document_templates SET is_active = false, updated_at = now() \
                 WHERE tenant_id = $1 AND code = $2",
            )
            .bind(claims.tenant_id)
            .bind(&code)
            .execute(&mut *tx)
            .await?;
        }
    }
    tx.commit().await?;
    Ok(Json(serde_json::json!({ "status": "ok" })))
}

/// Document-render routes.
pub fn router() -> axum::Router<AppState> {
    axum::Router::new()
        .route("/api/documents/render", post(render_document))
        .route("/api/documents/{id}/download", get(download_document))
        .route("/api/documents/{id}/queue-print", post(queue_print))
        .route(
            "/api/documents/print-jobs/claim",
            post(delivery::claim_print_jobs),
        )
        .route(
            "/api/documents/print-jobs/{id}/result",
            post(delivery::report_print_job),
        )
        .route(
            "/api/documents/render/templates/{code}/preview",
            get(preview_template),
        )
        .route("/api/documents/render/templates", get(list_templates))
        .route("/api/documents/render/templates/{code}", put(save_template))
}

#[cfg(test)]
mod letterhead_tests {
    use medbrains_print_data::opd_card::HospitalRow;
    use serde_json::json;

    use super::letterhead_branding;

    const EMBLEM: &str = "data:image/png;base64,iVBORw0KGgo=";

    /// A hospital with an uploaded emblem and a full address.
    fn hospital() -> HospitalRow {
        HospitalRow {
            name: "Hospital Two".to_owned(),
            logo_url: Some(EMBLEM.to_owned()),
            name_banner_url: None,
            address: Some("12 Main Road, Near Bus Stand, Salem, 636001".to_owned()),
            phone: Some("0427 000000".to_owned()),
            registration_no: None,
        }
    }

    type Outcome = Result<(), Box<dyn std::error::Error>>;

    /// The case sheet rendered by the print engine with this branding.
    fn case_sheet(branding: &serde_json::Value) -> Result<String, Box<dyn std::error::Error>> {
        let template =
            medbrains_print::templates::find_template("clinical_notes").ok_or("no template")?;
        let mut ctx: serde_json::Value = serde_json::from_str(template.sample_context)?;
        ctx["branding"] = branding.clone();
        Ok(medbrains_print::engine::render_html(template.html, &ctx)?)
    }

    #[test]
    fn the_case_sheet_prints_the_uploaded_emblem_and_full_address() -> Outcome {
        let html = case_sheet(&letterhead_branding(&hospital(), None))?;
        assert!(html.contains("class=\"logo\""), "emblem printed");
        assert!(html.contains("iVBORw0KGgo="), "the uploaded emblem: {html}");
        assert!(
            html.contains("Near Bus Stand, Salem, 636001"),
            "full address"
        );
        Ok(())
    }

    #[test]
    fn a_letterhead_logo_wins_and_a_null_does_not_blank_the_emblem() {
        let set = letterhead_branding(&hospital(), Some(json!({ "logo_url": "https://x/l.png" })));
        assert_eq!(set["logo_url"], "https://x/l.png");
        let null = letterhead_branding(&hospital(), Some(json!({ "logo_url": null })));
        assert_eq!(null["logo_url"], EMBLEM);
    }

    #[test]
    fn show_logo_off_prints_no_emblem() -> Outcome {
        let branding = letterhead_branding(&hospital(), Some(json!({ "show_logo": false })));
        assert!(!case_sheet(&branding)?.contains("class=\"logo\""));
        Ok(())
    }
}

#[cfg(test)]
mod signature_tests {
    use serde_json::json;

    use super::sign_or_mark_draft;

    #[test]
    fn an_unsigned_clinical_document_prints_as_a_draft() {
        let mut ctx = json!({ "signatures": [] });
        assert_eq!(sign_or_mark_draft(&mut ctx, "none"), "draft");
        assert_eq!(sign_or_mark_draft(&mut ctx, "cancelled"), "cancelled");
    }

    #[test]
    fn a_signed_document_prints_its_first_signature() {
        let mut ctx = json!({ "signatures": [{ "verify_ref": "abc" }, { "verify_ref": "def" }] });
        assert_eq!(sign_or_mark_draft(&mut ctx, "none"), "none");
        assert_eq!(ctx["signature"]["verify_ref"], "abc");
    }

    #[test]
    fn a_nested_signature_prints_with_the_qr_to_its_public_check() {
        let mut ctx = json!({ "discharge": { "signatures": [
            { "verify_ref": "abc", "verify_url": "https://h.example/verify/signature/ab" }
        ] } });
        super::stamp_signature_qr(&mut ctx).expect("qr");
        assert_eq!(ctx["signature"]["verify_ref"], "abc");
        let svg = ctx["signature"]["verify_qr_svg"]
            .as_str()
            .unwrap_or_default();
        assert!(svg.contains("<svg"), "the QR is drawn: {svg}");
    }

    #[test]
    fn a_signature_without_a_link_prints_no_qr() {
        let mut ctx = json!({ "lab": { "signatures": [{ "verify_ref": "abc" }] } });
        super::stamp_signature_qr(&mut ctx).expect("no qr");
        assert!(ctx["signature"].get("verify_qr_svg").is_none());
    }

    #[test]
    fn a_bill_is_not_a_signed_document() {
        let mut ctx = json!({ "total": 100 });
        assert_eq!(sign_or_mark_draft(&mut ctx, "none"), "none");
        assert!(ctx.get("signature").is_none());
    }
}
