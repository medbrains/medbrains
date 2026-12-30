//! Audit trail and access log.
//!
//! # Why the access-log reads take no record check
//!
//! `list_access_log` and `patient_access_log` both emit patient names, and
//! `patient_access_log` takes a patient id straight from the path. Neither
//! calls `require_patient_access`, deliberately.
//!
//! An access log exists to show who reached a record they should not have.
//! Requiring a care relationship before the privacy officer may read it would
//! mean the only accesses reviewable are the ones already authorized — the
//! improper access is exactly the entry a care-relationship check would hide.
//!
//! `audit.access_view` is held by one role, `audit_officer`, and by nothing
//! else (`crates/medbrains-core/src/access/roles.rs`); `doctor` and `nurse`
//! hold only `audit.start`. So the exemption is bounded by a code that means
//! oversight and not care.
//!
//! **What would retire it:** granting `audit.access_view` to a clinical role.
//! At that point the log needs its own scoping, because a clinician reading
//! who has looked at a patient is reading a fact about the patient.
//!
//! # Why `log_access` takes no permission
//!
//! It records that the caller viewed something, attributed to `claims.sub`
//! and to no one else. Gating it on a permission would mean any role not
//! granted that code quietly stops being audited — the trail would go quiet
//! for exactly the accounts whose configuration nobody reviewed.
//!
//! **Its ceiling:** the entity, module and patient id are caller-supplied, so
//! a user can record a view they did not perform. They cannot record one
//! against another user, and they cannot erase their own. The log is
//! therefore sound as evidence that an access happened and unsound as
//! evidence that one did not. Server-side emission at the read site is what
//! would close that, and is a larger change than this sweep.

use axum::{
    Extension, Json,
    extract::{Path, Query, State},
    http::HeaderMap,
    response::IntoResponse,
};
use medbrains_core::audit::{
    AccessLogEntry, AccessLogQuery, ActionCount, AuditLogEntry, AuditLogQuery, AuditLogSummary,
    AuditStats, DistinctValue, LogAccessRequest, ModuleCount, UserActionCount,
};
use medbrains_core::permissions;
use medbrains_server_core::pagination::resolve_keyset_window;
use uuid::Uuid;

use crate::{
    error::AppError, middleware::auth::Claims, middleware::authorization::require_permission,
    state::AppState,
};
use medbrains_server_core::step_up::{StepUpProof, export_download_headers, require_step_up};

fn parse_uuid(s: &Option<String>) -> Option<Uuid> {
    s.as_deref().and_then(|v| v.parse::<Uuid>().ok())
}

/// List tenant audit log rows with `O(log n)` `(created_at, id)` keyset (`?after=`) or `?page=`.
pub async fn list_audit_log(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Query(params): Query<AuditLogQuery>,
) -> Result<(HeaderMap, Json<Vec<AuditLogSummary>>), AppError> {
    // allow-soft-deleted: the audit log keeps every entry, including those by people deleted since.
    require_permission(&claims, permissions::audit::VIEW)?;
    let win = resolve_keyset_window(params.after.as_deref(), params.page, params.per_page)
        .map_err(|r| AppError::BadRequest(format!("invalid after cursor: {r}")))?;
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;
    let mut rows = sqlx::query_as::<_, AuditLogSummary>(
        "SELECT a.id, u.full_name AS user_name, a.action, a.entity_type, a.entity_id, a.module, a.description, a.acting_agent, a.created_at \
         FROM audit_log a LEFT JOIN users u ON u.id = a.user_id \
         WHERE ($1::text IS NULL OR a.module = $1) AND ($2::text IS NULL OR a.entity_type = $2) \
         AND ($3::uuid IS NULL OR a.entity_id = $3) AND ($4::uuid IS NULL OR a.user_id = $4) AND ($5::text IS NULL OR a.action = $5) \
         AND ($6::timestamptz IS NULL OR a.created_at >= $6::timestamptz) AND ($7::timestamptz IS NULL OR a.created_at <= $7::timestamptz) \
         AND ($10::timestamptz IS NULL OR (a.created_at, a.id) < ($10::timestamptz, $11::uuid)) \
         ORDER BY a.created_at DESC, a.id DESC LIMIT $8 OFFSET $9",
    )
    .bind(&params.module)
    .bind(&params.entity_type)
    .bind(parse_uuid(&params.entity_id))
    .bind(parse_uuid(&params.user_id))
    .bind(&params.action)
    .bind(&params.from)
    .bind(&params.to)
    .bind(win.fetch_limit)
    .bind(win.offset)
    .bind(win.after.map(|c| c.created_at))
    .bind(win.after.map(|c| c.id))
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    let hdr = win.finish_headers(&mut rows, |r| (r.created_at, r.id));
    Ok((hdr, Json(rows)))
}

// ── Get single audit entry (full detail) ─────────────────
pub async fn get_audit_entry(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(id): Path<Uuid>,
) -> Result<Json<AuditLogEntry>, AppError> {
    require_permission(&claims, permissions::audit::VIEW)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;

    let row = sqlx::query_as::<_, AuditLogEntry>(
        "SELECT a.id, a.user_id, u.full_name AS user_name, a.action, a.entity_type, \
         a.entity_id, a.old_values, a.new_values, a.ip_address, a.module, \
         a.description, a.acting_agent, a.created_at \
         FROM audit_log a \
         LEFT JOIN users u ON u.id = a.user_id \
         WHERE a.id = $1",
    )
    .bind(id)
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(row))
}

// ── Entity audit trail ───────────────────────────────────
pub async fn entity_audit_trail(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path((entity_type, entity_id)): Path<(String, Uuid)>,
) -> Result<Json<Vec<AuditLogEntry>>, AppError> {
    require_permission(&claims, permissions::audit::VIEW)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;

    let rows = sqlx::query_as::<_, AuditLogEntry>(
        "SELECT a.id, a.user_id, u.full_name AS user_name, a.action, a.entity_type, \
         a.entity_id, a.old_values, a.new_values, a.ip_address, a.module, \
         a.description, a.acting_agent, a.created_at \
         FROM audit_log a \
         LEFT JOIN users u ON u.id = a.user_id \
         WHERE a.entity_type = $1 AND a.entity_id = $2 \
         ORDER BY a.created_at DESC LIMIT 5000",
    )
    .bind(&entity_type)
    .bind(entity_id)
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(rows))
}

// ── Audit stats (dashboard) ──────────────────────────────
#[derive(sqlx::FromRow)]
struct CountRow {
    count: i64,
}

pub async fn audit_stats(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<AuditStats>, AppError> {
    require_permission(&claims, permissions::audit::VIEW)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;

    let total = sqlx::query_as::<_, CountRow>("SELECT COUNT(*)::bigint AS count FROM audit_log")
        .fetch_one(&mut *tx)
        .await?;

    let today = sqlx::query_as::<_, CountRow>(
        "SELECT COUNT(*)::bigint AS count FROM audit_log \
         WHERE (created_at >= CURRENT_DATE AND created_at < CURRENT_DATE + 1)",
    )
    .fetch_one(&mut *tx)
    .await?;

    let top_modules = sqlx::query_as::<_, ModuleCount>(
        "SELECT module, COUNT(*)::bigint AS count FROM audit_log \
         GROUP BY module ORDER BY count DESC LIMIT 10",
    )
    .fetch_all(&mut *tx)
    .await?;

    let top_users = sqlx::query_as::<_, UserActionCount>(
        "SELECT u.full_name AS user_name, COUNT(*)::bigint AS count \
         FROM audit_log a LEFT JOIN users u ON u.id = a.user_id \
         GROUP BY u.full_name ORDER BY count DESC LIMIT 10",
    )
    .fetch_all(&mut *tx)
    .await?;

    let action_breakdown = sqlx::query_as::<_, ActionCount>(
        "SELECT action, COUNT(*)::bigint AS count FROM audit_log \
         GROUP BY action ORDER BY count DESC LIMIT 5000",
    )
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;

    Ok(Json(AuditStats {
        total_entries: total.count,
        today_entries: today.count,
        top_modules,
        top_users,
        action_breakdown,
    }))
}

// ── List access log (paginated, filtered) ────────────────
/// One run of the tamper-evidence check.
#[derive(Debug, serde::Serialize, sqlx::FromRow)]
pub struct ChainVerification {
    pub id: Uuid,
    pub completed_at: Option<chrono::DateTime<chrono::Utc>>,
    pub rows_checked: i64,
    pub head_hash: Option<String>,
    pub broken_at: Option<Uuid>,
    pub valid: bool,
    pub duration_ms: Option<i32>,
    pub triggered_by: String,
}

/// `GET /api/audit/chain-verifications`
///
/// The nightly job has always written its result to
/// `audit_chain_verifications` and nothing has ever read it. A tamper-evident
/// audit log whose verdict nobody can see provides no evidence of anything:
/// a broken chain — the single event the whole mechanism exists to detect —
/// would reach stderr and a table with no reader.
#[tracing::instrument(skip_all, fields(tenant_id = %claims.tenant_id))]
pub async fn list_chain_verifications(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<Vec<ChainVerification>>, AppError> {
    require_permission(&claims, permissions::audit::VIEW)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;

    // Bounded: this is a history panel, not an export. One run per night means
    // 60 rows is two months, which is as far back as anyone reads on a screen.
    let rows = sqlx::query_as!(
        // allow-raw-sql: compile-time checked, filtered by tenant_id
        ChainVerification,
        "SELECT id, completed_at, rows_checked, head_hash, broken_at, valid, \
                duration_ms, triggered_by \
           FROM audit_chain_verifications \
          WHERE tenant_id = $1 AND deleted_at IS NULL \
          ORDER BY started_at DESC \
          LIMIT 60",
        claims.tenant_id,
    )
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(rows))
}

/// List PHI access log rows with `O(log n)` `(created_at, id)` keyset (`?after=`) or `?page=`.
pub async fn list_access_log(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Query(params): Query<AccessLogQuery>,
) -> Result<(HeaderMap, Json<Vec<AccessLogEntry>>), AppError> {
    // allow-soft-deleted: the access log keeps every entry, including those by or about people deleted since.
    require_permission(&claims, permissions::audit::ACCESS_VIEW)?;
    let win = resolve_keyset_window(params.after.as_deref(), params.page, params.per_page)
        .map_err(|r| AppError::BadRequest(format!("invalid after cursor: {r}")))?;
    let (after_ts, after_id) = win.after_parts();
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;
    let mut rows = sqlx::query_as::<_, AccessLogEntry>(
        "SELECT al.id, al.user_id, u.full_name AS user_name, al.entity_type, al.entity_id, al.patient_id, (p.first_name || ' ' || p.last_name) AS patient_name, al.action, al.ip_address, al.module, al.acting_agent, al.created_at \
         FROM access_log al LEFT JOIN users u ON u.id = al.user_id LEFT JOIN patients p ON p.id = al.patient_id \
         WHERE ($1::uuid IS NULL OR al.patient_id = $1) AND ($2::uuid IS NULL OR al.user_id = $2) AND ($3::text IS NULL OR al.entity_type = $3) AND ($4::text IS NULL OR al.module = $4) \
         AND ($5::timestamptz IS NULL OR al.created_at >= $5::timestamptz) AND ($6::timestamptz IS NULL OR al.created_at <= $6::timestamptz) \
         AND ($9::timestamptz IS NULL OR (al.created_at, al.id) < ($9::timestamptz, $10::uuid)) \
         ORDER BY al.created_at DESC, al.id DESC LIMIT $7 OFFSET $8",
    )
    .bind(parse_uuid(&params.patient_id))
    .bind(parse_uuid(&params.user_id))
    .bind(&params.entity_type)
    .bind(&params.module)
    .bind(&params.from)
    .bind(&params.to)
    .bind(win.fetch_limit)
    .bind(win.offset)
    .bind(after_ts)
    .bind(after_id)
    .fetch_all(&mut *tx)
    .await?;
    tx.commit().await?;
    let hdr = win.finish_headers(&mut rows, |r| (r.created_at, r.id));
    Ok((hdr, Json(rows)))
}

// ── Log an access event ──────────────────────────────────
pub async fn log_access(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<LogAccessRequest>,
) -> Result<Json<serde_json::Value>, AppError> {
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;

    sqlx::query(
        "INSERT INTO access_log (tenant_id, user_id, entity_type, entity_id, patient_id, \
         action, module) \
         VALUES ($1, $2, $3, $4, $5, 'view', $6)",
    )
    .bind(claims.tenant_id)
    .bind(claims.sub)
    .bind(&body.entity_type)
    .bind(body.entity_id)
    .bind(body.patient_id)
    .bind(&body.module)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(serde_json::json!({"ok": true})))
}

// ── Patient access log ───────────────────────────────────
pub async fn patient_access_log(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(patient_id): Path<Uuid>,
) -> Result<Json<Vec<AccessLogEntry>>, AppError> {
    require_permission(&claims, permissions::audit::ACCESS_VIEW)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;

    let rows = sqlx::query_as::<_, AccessLogEntry>(
        "SELECT al.id, al.user_id, u.full_name AS user_name, al.entity_type, \
         al.entity_id, al.patient_id, (p.first_name || ' ' || p.last_name) AS patient_name, \
         al.action, al.ip_address, al.module, al.acting_agent, al.created_at \
         FROM access_log al \
         LEFT JOIN users u ON u.id = al.user_id \
         LEFT JOIN patients p ON p.id = al.patient_id \
         WHERE al.patient_id = $1 \
         ORDER BY al.created_at DESC \
         LIMIT 200",
    )
    .bind(patient_id)
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(rows))
}

// ── List distinct modules ────────────────────────────────
pub async fn list_modules(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<Vec<String>>, AppError> {
    require_permission(&claims, permissions::audit::VIEW)?;
    // allow-soft-deleted: audit filter options must cover every audit entry ever written

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;

    let rows = sqlx::query_as::<_, DistinctValue>(
        "SELECT DISTINCT module AS value FROM audit_log \
         WHERE module IS NOT NULL ORDER BY module LIMIT 5000",
    )
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;
    let values: Vec<String> = rows.into_iter().filter_map(|r| r.value).collect();
    Ok(Json(values))
}

// ── List distinct entity types ────────────────────────────
pub async fn list_entity_types(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<Vec<String>>, AppError> {
    require_permission(&claims, permissions::audit::VIEW)?;
    // allow-soft-deleted: audit filter options must cover every audit entry ever written

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;

    let rows = sqlx::query_as::<_, DistinctValue>(
        "SELECT DISTINCT entity_type AS value FROM audit_log \
         ORDER BY entity_type LIMIT 5000",
    )
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;
    let values: Vec<String> = rows.into_iter().filter_map(|r| r.value).collect();
    Ok(Json(values))
}

// ── Export audit log (CSV or JSON) ───────────────────────
/// `GET /api/audit/export` — export audit log rows as CSV or JSON (requires fresh step-up and stamps `X-Exported-By`).
pub async fn export_audit_log(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    proof: StepUpProof,
    Query(params): Query<AuditLogQuery>,
) -> Result<impl IntoResponse, AppError> {
    require_permission(&claims, permissions::audit::EXPORT)?;
    require_step_up(&state, &proof, &claims)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;

    let rows = sqlx::query_as::<_, AuditLogSummary>(
        "SELECT a.id, u.full_name AS user_name, a.action, a.entity_type, \
         a.entity_id, a.module, a.description, a.acting_agent, a.created_at \
         FROM audit_log a \
         LEFT JOIN users u ON u.id = a.user_id \
         WHERE ($1::text IS NULL OR a.module = $1) \
         AND ($2::text IS NULL OR a.entity_type = $2) \
         AND ($3::uuid IS NULL OR a.entity_id = $3) \
         AND ($4::uuid IS NULL OR a.user_id = $4) \
         AND ($5::text IS NULL OR a.action = $5) \
         AND ($6::timestamptz IS NULL OR a.created_at >= $6::timestamptz) \
         AND ($7::timestamptz IS NULL OR a.created_at <= $7::timestamptz) \
         ORDER BY a.created_at DESC \
         LIMIT 10000",
    )
    .bind(&params.module)
    .bind(&params.entity_type)
    .bind(parse_uuid(&params.entity_id))
    .bind(parse_uuid(&params.user_id))
    .bind(&params.action)
    .bind(&params.from)
    .bind(&params.to)
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;

    let is_json = params
        .format
        .as_deref()
        .is_some_and(|f| f.eq_ignore_ascii_case("json"));

    if is_json {
        let body = serde_json::to_string(&rows)
            .map_err(|e| AppError::Internal(format!("JSON serialization failed: {e}")))?;
        let headers = export_download_headers("application/json", "audit_log.json", &claims);
        return Ok((headers, body));
    }

    // Default: CSV
    let mut csv = String::from(
        "timestamp,user,acting_agent,module,action,entity_type,entity_id,description\n",
    );
    for r in &rows {
        csv.push_str(&format!(
            "{},{},{},{},{},{},{},{}\n",
            r.created_at,
            escape_csv(r.user_name.as_deref().unwrap_or("")),
            escape_csv(
                &r.acting_agent
                    .as_ref()
                    .map_or_else(String::new, ToString::to_string)
            ),
            escape_csv(r.module.as_deref().unwrap_or("")),
            r.action,
            r.entity_type,
            r.entity_id.map_or_else(String::new, |v| v.to_string()),
            escape_csv(r.description.as_deref().unwrap_or("")),
        ));
    }

    Ok((
        export_download_headers("text/csv", "audit_log.csv", &claims),
        csv,
    ))
}

/// Escape a value for CSV: wrap in quotes if it contains commas, quotes, or newlines.
fn escape_csv(value: &str) -> String {
    if value.contains(',') || value.contains('"') || value.contains('\n') {
        format!("\"{}\"", value.replace('"', "\"\""))
    } else {
        value.to_owned()
    }
}

// ── User activity ────────────────────────────────────────
pub async fn user_activity(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(user_id): Path<Uuid>,
) -> Result<Json<Vec<AuditLogSummary>>, AppError> {
    require_permission(&claims, permissions::audit::VIEW)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;

    let rows = sqlx::query_as::<_, AuditLogSummary>(
        "SELECT a.id, u.full_name AS user_name, a.action, a.entity_type, \
         a.entity_id, a.module, a.description, a.acting_agent, a.created_at \
         FROM audit_log a \
         LEFT JOIN users u ON u.id = a.user_id \
         WHERE a.user_id = $1 \
         ORDER BY a.created_at DESC \
         LIMIT 200",
    )
    .bind(user_id)
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(rows))
}

// ── Entity timeline (chronological) ──────────────────────
pub async fn entity_timeline(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path((entity_type, entity_id)): Path<(String, Uuid)>,
) -> Result<Json<Vec<AuditLogEntry>>, AppError> {
    require_permission(&claims, permissions::audit::VIEW)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;

    // Timeline is chronological (ASC) vs audit trail (DESC)
    let rows = sqlx::query_as::<_, AuditLogEntry>(
        "SELECT a.id, a.user_id, u.full_name AS user_name, a.action, a.entity_type, \
         a.entity_id, a.old_values, a.new_values, a.ip_address, a.module, \
         a.description, a.acting_agent, a.created_at \
         FROM audit_log a \
         LEFT JOIN users u ON u.id = a.user_id \
         WHERE a.entity_type = $1 AND a.entity_id = $2 \
         ORDER BY a.created_at ASC LIMIT 5000",
    )
    .bind(&entity_type)
    .bind(entity_id)
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(rows))
}
