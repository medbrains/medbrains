//! Order Basket — atomic cross-module order signing.
//!
//! Per `RFCs/sprints/SPRINT-order-basket.md`. Single workspace, all orders
//! batched in client state, one `POST /api/orders/basket/sign` commits
//! everything in one Postgres transaction. Audit row in
//! `order_basket_signatures` captures the whole batch with warnings +
//! overrides + created order IDs.
//!
//! Endpoints:
//! - `POST /api/orders/basket/check`   — debounced CDS check across basket
//! - `POST /api/orders/basket/sign`    — atomic commit
//! - `GET  /api/orders/basket/drafts/{encounter_id}` — load draft for current user
//! - `PUT  /api/orders/basket/drafts/{encounter_id}` — save / upsert draft
//! - `DELETE /api/orders/basket/drafts/{encounter_id}` — clear draft
//!
//! Procedure + referral basket items are reserved in the type system but
//! not yet wired to a creation path — they'll land in a follow-up sprint.

use axum::routing::{get, post};
use axum::{
    Extension, Json,
    extract::{Path, State},
};
use chrono::{DateTime, Utc};
use medbrains_core::permissions;
use rust_decimal::Decimal;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

pub mod departments;

pub use departments::Departments;

use medbrains_server_core::{
    error::AppError,
    middleware::{
        auth::Claims,
        authorization::{is_bypass_role, require_permission},
    },
    state::AppState,
};

// ══════════════════════════════════════════════════════════
//  Basket item types — discriminated union
// ══════════════════════════════════════════════════════════

#[derive(Debug, Deserialize, Serialize, Clone)]
#[serde(tag = "kind", rename_all = "snake_case")]
pub enum BasketItem {
    Drug(BasketDrugItem),
    Lab(BasketLabItem),
    Radiology(BasketRadiologyItem),
    Procedure(BasketProcedureItem),
    Diet(BasketDietItem),
    Referral(BasketReferralItem),
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct BasketDrugItem {
    pub drug_id: Uuid,
    pub drug_name: String,
    pub dose: String,
    pub frequency: String,
    pub route: String,
    pub duration_days: Option<i32>,
    pub indication: Option<String>,
    pub is_prn: Option<bool>,
    pub instructions: Option<String>,
    pub quantity: i32,
    pub unit_price: Decimal,
    pub schedule_x_serial: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct BasketLabItem {
    pub test_id: Uuid,
    pub priority: Option<String>,
    pub indication: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct BasketRadiologyItem {
    pub modality_id: Uuid,
    /// The catalogue exam, when one was picked.
    #[serde(default)]
    pub exam_id: Option<Uuid>,
    pub body_part: Option<String>,
    pub body_part_code: Option<String>,
    pub body_part_laterality: Option<medbrains_core::body_site::Laterality>,
    pub clinical_indication: Option<String>,
    pub priority: Option<String>,
    pub scheduled_at: Option<String>,
    pub contrast_required: Option<bool>,
    pub pregnancy_checked: Option<bool>,
    /// She is pregnant: an ultrasound then opens a PC-PNDT Form F.
    #[serde(default)]
    pub patient_pregnant: Option<bool>,
    pub allergy_flagged: Option<bool>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct BasketProcedureItem {
    pub procedure_id: Uuid,
    pub indication: Option<String>,
    pub scheduled_at: Option<String>,
    pub notes: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct BasketDietItem {
    pub template_id: Option<Uuid>,
    pub diet_type: Option<String>,
    pub special_instructions: Option<String>,
    pub is_npo: Option<bool>,
    pub start_date: Option<String>,
    pub end_date: Option<String>,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct BasketReferralItem {
    pub to_specialty_id: Option<Uuid>,
    pub to_external_provider: Option<String>,
    pub reason: String,
    pub priority: Option<String>,
}

// ══════════════════════════════════════════════════════════
//  Warning shape
// ══════════════════════════════════════════════════════════

#[derive(Debug, Serialize, Deserialize, Clone)]
pub struct BasketWarning {
    pub code: String,
    pub severity: WarningSeverity,
    pub message: String,
    /// Indices into the basket items array this warning applies to.
    pub refs: Vec<usize>,
    pub detail: Option<Value>,
}

#[derive(Debug, Serialize, Deserialize, Clone, PartialEq, Eq)]
#[serde(rename_all = "UPPERCASE")]
pub enum WarningSeverity {
    Warn,
    Block,
}

#[derive(Debug, Deserialize, Serialize, Clone)]
pub struct WarningAck {
    pub code: String,
    pub override_reason: String,
}

// ══════════════════════════════════════════════════════════
//  Request/response types
// ══════════════════════════════════════════════════════════

#[derive(Debug, Deserialize)]
pub struct CheckBasketRequest {
    pub encounter_id: Uuid,
    pub patient_id: Uuid,
    pub items: Vec<BasketItem>,
}

#[derive(Debug, Serialize)]
pub struct CheckBasketResponse {
    pub warnings: Vec<BasketWarning>,
}

#[derive(Debug, Deserialize)]
pub struct SignBasketRequest {
    pub encounter_id: Uuid,
    pub patient_id: Uuid,
    pub items: Vec<BasketItem>,
    #[serde(default)]
    pub warnings_acknowledged: Vec<WarningAck>,
    pub client_session_id: Option<String>,
    pub device_id: Option<String>,
}

#[derive(Debug, Serialize)]
pub struct SignBasketResponse {
    pub signature_id: Uuid,
    pub created: Vec<CreatedOrderRef>,
    pub warnings: Vec<BasketWarning>,
}

#[derive(Debug, Serialize, Clone)]
pub struct CreatedOrderRef {
    pub item_index: usize,
    pub order_type: String,
    pub order_id: Uuid,
}

#[derive(Debug, Deserialize)]
pub struct SaveDraftRequest {
    pub items: Vec<BasketItem>,
    pub notes: Option<String>,
}

#[derive(Debug, Serialize, sqlx::FromRow)]
pub struct OrderBasketDraft {
    pub id: Uuid,
    pub tenant_id: Uuid,
    pub encounter_id: Uuid,
    pub owner_user_id: Uuid,
    pub items: Value,
    pub notes: Option<String>,
    pub created_at: DateTime<Utc>,
    pub updated_at: DateTime<Utc>,
}

// ══════════════════════════════════════════════════════════
//  Limits + constants
// ══════════════════════════════════════════════════════════

const MAX_BASKET_ITEMS: usize = 30;

fn has_permission(claims: &Claims, permission: &str) -> bool {
    is_bypass_role(claims) || claims.permissions.iter().any(|item| item == permission)
}

fn basket_item_permission(item: &BasketItem) -> Result<&'static str, AppError> {
    match item {
        BasketItem::Drug(_) => Ok(permissions::pharmacy::dispensing::CREATE),
        BasketItem::Lab(_) => Ok(permissions::lab::orders::CREATE),
        BasketItem::Radiology(_) => Ok(permissions::radiology::orders::CREATE),
        BasketItem::Diet(_) => Ok(permissions::diet::orders::CREATE),
        BasketItem::Procedure(_) => Err(AppError::BadRequest(
            "procedure orders via basket are not enabled".to_owned(),
        )),
        BasketItem::Referral(_) => Err(AppError::BadRequest(
            "referral orders via basket are not enabled".to_owned(),
        )),
    }
}

fn require_basket_item_permissions(claims: &Claims, items: &[BasketItem]) -> Result<(), AppError> {
    for item in items {
        require_permission(claims, basket_item_permission(item)?)?;
    }
    Ok(())
}

// ══════════════════════════════════════════════════════════
//  POST /api/orders/basket/check
// ══════════════════════════════════════════════════════════

pub async fn check_basket(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<CheckBasketRequest>,
) -> Result<Json<CheckBasketResponse>, AppError> {
    require_permission(&claims, permissions::order_basket::SIGN)?;

    if body.items.len() > MAX_BASKET_ITEMS {
        return Err(AppError::BadRequest(format!(
            "basket exceeds {MAX_BASKET_ITEMS}-item limit"
        )));
    }
    require_basket_item_permissions(&claims, &body.items)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;
    ensure_encounter_patient_in_tx(
        &mut tx,
        &claims.tenant_id,
        &body.encounter_id,
        &body.patient_id,
    )
    .await?;
    let warnings =
        run_basket_checks(&mut tx, &claims.tenant_id, &body.patient_id, &body.items).await?;
    tx.commit().await?;

    Ok(Json(CheckBasketResponse { warnings }))
}

// ══════════════════════════════════════════════════════════
//  POST /api/orders/basket/sign  — atomic commit
// ══════════════════════════════════════════════════════════

pub async fn sign_basket(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Extension(departments): Extension<Departments>,
    proof: medbrains_server_core::step_up::StepUpProof,
    Json(body): Json<SignBasketRequest>,
) -> Result<Json<SignBasketResponse>, AppError> {
    require_permission(&claims, permissions::order_basket::SIGN)?;
    // Signing a basket commits orders against the patient the body names.
    // require_basket_item_permissions below checks WHICH orders may be
    // signed; nothing checked WHOSE.
    medbrains_authz_gate::require_patient_access(&state, &claims, body.patient_id).await?;
    // A basket with a drug in it writes a prescription, which needs the same
    // fresh step-up as prescribing from the visit (opd create_prescription).
    if body
        .items
        .iter()
        .any(|item| matches!(item, BasketItem::Drug(_)))
    {
        medbrains_server_core::step_up::require_step_up(&state, &proof, &claims)?;
    }

    if body.items.is_empty() {
        return Err(AppError::BadRequest("basket is empty".to_owned()));
    }
    if body.items.len() > MAX_BASKET_ITEMS {
        return Err(AppError::BadRequest(format!(
            "basket exceeds {MAX_BASKET_ITEMS}-item limit"
        )));
    }
    require_basket_item_permissions(&claims, &body.items)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;
    ensure_encounter_patient_in_tx(
        &mut tx,
        &claims.tenant_id,
        &body.encounter_id,
        &body.patient_id,
    )
    .await?;

    // Defense-in-depth: re-run CDS inside the sign tx. If a BLOCK warning
    // has appeared since the client's last check and is not in
    // warnings_acknowledged, reject the sign.
    let warnings =
        run_basket_checks(&mut tx, &claims.tenant_id, &body.patient_id, &body.items).await?;
    if let Some(unacked) = first_unacknowledged_block(&warnings, &body.warnings_acknowledged) {
        if !warning_is_overrideable(&unacked.code) {
            return Err(AppError::BadRequest(format!(
                "blocking warning '{}' cannot be overridden; resolve the unsafe order before signing",
                unacked.code
            )));
        }
        return Err(AppError::BadRequest(format!(
            "blocking warning '{}' must be acknowledged with override_reason before signing",
            unacked.code
        )));
    }
    if warnings.iter().any(|warning| {
        warning.severity == WarningSeverity::Block
            && warning_is_overrideable(&warning.code)
            && ack_for_warning(&body.warnings_acknowledged, &warning.code).is_some()
    }) {
        require_permission(&claims, permissions::pharmacy::safety::OVERRIDE)?;
    }

    // Dispatch each item to its in-tx creation path. Any failure aborts
    // the whole basket via tx rollback.
    let mut created: Vec<CreatedOrderRef> = Vec::with_capacity(body.items.len());
    for (idx, item) in body.items.iter().enumerate() {
        let r = dispatch_item_with_savepoint(
            &mut tx,
            &departments,
            &claims,
            &body.encounter_id,
            &body.patient_id,
            item,
        )
        .await
        .map_err(|e| AppError::BadRequest(format!("basket item #{idx} failed: {e}")))?;
        created.push(CreatedOrderRef {
            item_index: idx,
            order_type: r.order_type,
            order_id: r.order_id,
        });
    }

    // Audit row — full snapshot, warnings, overrides, created IDs
    let snapshot = serde_json::to_value(&body.items)
        .map_err(|e| AppError::Internal(format!("snapshot serialize: {e}")))?;
    let warnings_json = serde_json::to_value(&warnings)
        .map_err(|e| AppError::Internal(format!("warnings serialize: {e}")))?;
    let acks_json = serde_json::to_value(&body.warnings_acknowledged)
        .map_err(|e| AppError::Internal(format!("acks serialize: {e}")))?;
    let overrides_json = serde_json::to_value(
        body.warnings_acknowledged
            .iter()
            .map(|a| json!({ "code": a.code, "reason": a.override_reason }))
            .collect::<Vec<_>>(),
    )
    .map_err(|e| AppError::Internal(format!("overrides serialize: {e}")))?;
    let created_json = serde_json::to_value(&created)
        .map_err(|e| AppError::Internal(format!("created serialize: {e}")))?;

    let signature_id: Uuid = sqlx::query_scalar(
        "INSERT INTO order_basket_signatures \
         (tenant_id, encounter_id, patient_id, signed_by, items_count, \
          items_snapshot, warnings_returned, warnings_acknowledged, \
          override_reasons, created_order_ids, client_session_id, device_id) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12) \
         RETURNING id",
    )
    .bind(claims.tenant_id)
    .bind(body.encounter_id)
    .bind(body.patient_id)
    .bind(claims.sub)
    .bind(i32::try_from(body.items.len()).unwrap_or(i32::MAX))
    .bind(snapshot)
    .bind(warnings_json)
    .bind(acks_json)
    .bind(overrides_json)
    .bind(created_json)
    .bind(body.client_session_id.as_deref())
    .bind(body.device_id.as_deref())
    .fetch_one(&mut *tx)
    .await?;

    // Clear any draft for this (tenant, encounter, owner) — basket
    // committed, draft is stale.
    let _ = sqlx::query(
        "DELETE FROM order_basket_drafts \
         WHERE tenant_id = $1 AND encounter_id = $2 AND owner_user_id = $3",
    )
    .bind(claims.tenant_id)
    .bind(body.encounter_id)
    .bind(claims.sub)
    .execute(&mut *tx)
    .await;

    tx.commit().await?;

    if let Some(lab) = departments.lab {
        for created_order in created.iter().filter(|item| item.order_type == "lab") {
            (lab.grant_access)(&state, &claims, created_order.order_id).await?;
        }
    }
    // A prescription from the basket reaches the pharmacy's queue, which its
    // permission scopes; the visit is not handed to the Pharmacy department
    // (that opened the whole record, with no end — migration 1413).

    // Post-commit side-effects via outbox (durable, non-blocking).
    // SMS to patient + pharmacy notification queued; failures here do not
    // affect the sign response — they retry async per outbox backoff.
    if let Err(e) = queue_post_sign_side_effects(&state, &claims, &body, &created).await {
        tracing::warn!(error = %e, "failed to queue post-sign outbox events");
    }

    Ok(Json(SignBasketResponse {
        signature_id,
        created,
        warnings,
    }))
}

// ══════════════════════════════════════════════════════════
//  POST /api/orders/basket/preview-cost
// ══════════════════════════════════════════════════════════

#[derive(Debug, Deserialize)]
pub struct PreviewCostRequest {
    pub items: Vec<BasketItem>,
}

#[derive(Debug, Serialize)]
pub struct PreviewCostLine {
    pub item_index: usize,
    pub kind: &'static str,
    pub label: String,
    pub unit_price: Decimal,
    pub quantity: Decimal,
    pub line_total: Decimal,
    pub source: &'static str,
}

#[derive(Debug, Serialize)]
pub struct PreviewCostResponse {
    pub lines: Vec<PreviewCostLine>,
    pub subtotal: Decimal,
    pub estimated_tax: Decimal,
    pub estimated_total: Decimal,
    pub preauth_threshold: Decimal,
    pub exceeds_preauth: bool,
}

/// Best-effort cost estimate for a basket. Drug pricing is taken
/// directly from the basket item (already populated by the picker).
/// Lab + radiology pricing is looked up from the test/modality master.
pub async fn preview_cost(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<PreviewCostRequest>,
) -> Result<Json<PreviewCostResponse>, AppError> {
    require_permission(&claims, permissions::order_basket::SIGN)?;

    if body.items.len() > MAX_BASKET_ITEMS {
        return Err(AppError::BadRequest(format!(
            "basket exceeds {MAX_BASKET_ITEMS}-item limit"
        )));
    }
    require_basket_item_permissions(&claims, &body.items)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;

    let mut lines = Vec::with_capacity(body.items.len());
    let mut subtotal = Decimal::ZERO;

    for (idx, item) in body.items.iter().enumerate() {
        let line = match item {
            BasketItem::Drug(it) => {
                let qty = Decimal::from(it.quantity);
                let total = it.unit_price * qty;
                PreviewCostLine {
                    item_index: idx,
                    kind: "drug",
                    label: it.drug_name.clone(),
                    unit_price: it.unit_price,
                    quantity: qty,
                    line_total: total,
                    source: "basket_item",
                }
            }
            BasketItem::Lab(it) => {
                let row: Option<(String, Option<Decimal>)> = sqlx::query_as(
                    "SELECT name, COALESCE(price, 0) FROM lab_test_catalog \
                     WHERE id = $1 AND tenant_id = $2",
                )
                .bind(it.test_id)
                .bind(claims.tenant_id)
                .fetch_optional(&mut *tx)
                .await?;
                let (label, price) = row.unwrap_or_else(|| (format!("Lab {}", it.test_id), None));
                let unit_price = price.unwrap_or(Decimal::ZERO);
                PreviewCostLine {
                    item_index: idx,
                    kind: "lab",
                    label,
                    unit_price,
                    quantity: Decimal::ONE,
                    line_total: unit_price,
                    source: "lab_test_catalog",
                }
            }
            BasketItem::Radiology(it) => {
                // Priced the way billing will charge it: the exam's charge
                // code, else `RAD-<modality code>`, looked up in charge_master.
                let row: Option<(String, Option<Decimal>)> = sqlx::query_as(
                    "SELECT COALESCE(re.name, rm.name), cm.base_price \
                     FROM radiology_modalities rm \
                     LEFT JOIN radiology_exams re \
                       ON re.id = $3 AND re.tenant_id = rm.tenant_id AND re.deleted_at IS NULL \
                     LEFT JOIN charge_master cm ON cm.tenant_id = rm.tenant_id \
                       AND cm.code = COALESCE(re.charge_code, 'RAD-' || rm.code) \
                       AND cm.deleted_at IS NULL AND cm.is_active \
                     WHERE rm.id = $1 AND rm.tenant_id = $2",
                )
                .bind(it.modality_id)
                .bind(claims.tenant_id)
                .bind(it.exam_id)
                .fetch_optional(&mut *tx)
                .await?;
                let (label, price) =
                    row.unwrap_or_else(|| (format!("Radiology {}", it.modality_id), None));
                let unit_price = price.unwrap_or(Decimal::ZERO);
                PreviewCostLine {
                    item_index: idx,
                    kind: "radiology",
                    label,
                    unit_price,
                    quantity: Decimal::ONE,
                    line_total: unit_price,
                    source: "charge_master",
                }
            }
            BasketItem::Procedure(_) => PreviewCostLine {
                item_index: idx,
                kind: "procedure",
                label: "Procedure (priced at billing)".to_owned(),
                unit_price: Decimal::ZERO,
                quantity: Decimal::ONE,
                line_total: Decimal::ZERO,
                source: "deferred",
            },
            BasketItem::Diet(_) => PreviewCostLine {
                item_index: idx,
                kind: "diet",
                label: "Diet order (no charge)".to_owned(),
                unit_price: Decimal::ZERO,
                quantity: Decimal::ONE,
                line_total: Decimal::ZERO,
                source: "n/a",
            },
            BasketItem::Referral(_) => PreviewCostLine {
                item_index: idx,
                kind: "referral",
                label: "Referral (no charge)".to_owned(),
                unit_price: Decimal::ZERO,
                quantity: Decimal::ONE,
                line_total: Decimal::ZERO,
                source: "n/a",
            },
        };
        subtotal += line.line_total;
        lines.push(line);
    }

    tx.commit().await?;

    // Tax + pre-auth threshold come from tenant_settings; fall back to
    // sensible defaults so the preview always renders something useful.
    let tax_pct: Decimal = lookup_setting_decimal(&state, &claims.tenant_id, "billing.tax_pct")
        .await
        .unwrap_or_else(|| Decimal::new(0, 0));
    let preauth_threshold: Decimal =
        lookup_setting_decimal(&state, &claims.tenant_id, "insurance.preauth_threshold")
            .await
            .unwrap_or_else(|| Decimal::new(50_000, 0));

    let estimated_tax = subtotal * tax_pct / Decimal::new(100, 0);
    let estimated_total = subtotal + estimated_tax;

    Ok(Json(PreviewCostResponse {
        lines,
        subtotal,
        estimated_tax,
        estimated_total,
        preauth_threshold,
        exceeds_preauth: estimated_total > preauth_threshold,
    }))
}

async fn lookup_setting_decimal(state: &AppState, tenant_id: &Uuid, key: &str) -> Option<Decimal> {
    // Returns Option: no connection is the same as no setting, which is what
    // every caller already handles.
    let mut conn = medbrains_db::pool::tenant_conn(&state.db, tenant_id)
        .await
        .ok()?;
    let val: Option<Value> = sqlx::query_scalar(
        "SELECT value FROM tenant_settings \
         WHERE tenant_id = $1 AND key = $2 LIMIT 1",
    )
    .bind(tenant_id)
    .bind(key)
    .fetch_optional(&mut *conn)
    .await
    .ok()
    .flatten();

    val.and_then(|v| match v {
        Value::Number(n) => n.as_f64().and_then(|f| Decimal::try_from(f).ok()),
        Value::String(s) => s.parse::<Decimal>().ok(),
        _ => None,
    })
}

// ══════════════════════════════════════════════════════════
//  GET /api/orders/basket/previous/{patient_id}
// ══════════════════════════════════════════════════════════

#[derive(Debug, Deserialize)]
pub struct CarryForwardQuery {
    pub exclude_encounter_id: Option<Uuid>,
}

#[derive(Debug, Serialize)]
pub struct CarryForwardItem {
    pub kind: &'static str,
    pub label: String,
    pub source_encounter_id: Uuid,
    pub source_order_id: Uuid,
    pub created_at: DateTime<Utc>,
    pub item: Value,
}

/// Returns drug/lab/radiology orders from the patient's most recent
/// previous encounter, shaped as basket items the user can re-add.
/// `exclude_encounter_id` is the current encounter (don't carry from
/// itself).
pub async fn carry_forward(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(patient_id): Path<Uuid>,
    axum::extract::Query(q): axum::extract::Query<CarryForwardQuery>,
) -> Result<Json<Vec<CarryForwardItem>>, AppError> {
    require_permission(&claims, permissions::order_basket::DRAFT)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;

    let prev_enc: Option<(Uuid, DateTime<Utc>)> = sqlx::query_as(
        "SELECT id, created_at FROM encounters \
         WHERE tenant_id = $1 AND patient_id = $2 \
           AND ($3::UUID IS NULL OR id <> $3) \
         ORDER BY created_at DESC LIMIT 1",
    )
    .bind(claims.tenant_id)
    .bind(patient_id)
    .bind(q.exclude_encounter_id)
    .fetch_optional(&mut *tx)
    .await?;

    let Some((prev_id, _)) = prev_enc else {
        tx.commit().await?;
        return Ok(Json(Vec::new()));
    };

    let mut out: Vec<CarryForwardItem> = Vec::new();

    if has_permission(&claims, permissions::pharmacy::dispensing::CREATE) {
        let drugs = sqlx::query_as::<
            _,
            (
                Uuid,
                Uuid,
                String,
                String,
                String,
                Option<String>,
                String,
                Decimal,
                DateTime<Utc>,
            ),
        >(
            "SELECT pi.id, COALESCE(pi.catalog_item_id, pc.id) AS drug_id, \
                    pi.drug_name, pi.dosage, pi.frequency, pi.route, pi.duration, \
                    COALESCE(pc.base_price, 0) AS unit_price, pi.created_at \
             FROM prescriptions pr \
             JOIN prescription_items pi \
               ON pi.prescription_id = pr.id AND pi.tenant_id = pr.tenant_id \
             LEFT JOIN LATERAL ( \
                 SELECT c.id, c.base_price \
                 FROM pharmacy_catalog c \
                 WHERE c.tenant_id = pi.tenant_id \
                   AND c.is_active = true \
                   AND ( \
                       c.id = pi.catalog_item_id \
                       OR lower(c.name) = lower(pi.drug_name) \
                       OR (c.generic_name IS NOT NULL AND lower(c.generic_name) = lower(pi.drug_name)) \
                   ) \
                 ORDER BY \
                   CASE \
                     WHEN c.id = pi.catalog_item_id THEN 0 \
                     WHEN lower(c.name) = lower(pi.drug_name) THEN 1 \
                     ELSE 2 \
                   END, \
                   c.name \
                 LIMIT 1 \
             ) pc ON true \
             WHERE pr.tenant_id = $1 AND pr.encounter_id = $2 \
               AND pi.item_status = 'active' \
               AND COALESCE(pi.catalog_item_id, pc.id) IS NOT NULL \
             ORDER BY pi.created_at DESC LIMIT 20",
        )
        .bind(claims.tenant_id)
        .bind(prev_id)
        .fetch_all(&mut *tx)
        .await?;

        for (id, drug_id, drug_name, dose, frequency, route, duration, unit_price, created_at) in
            drugs
        {
            out.push(CarryForwardItem {
                kind: "drug",
                label: format!("{drug_name} {dose}"),
                source_encounter_id: prev_id,
                source_order_id: id,
                created_at,
                item: json!({
                    "kind": "drug",
                    "drug_id": drug_id,
                    "drug_name": drug_name,
                    "dose": dose,
                    "frequency": frequency,
                    "route": route.unwrap_or_else(|| "PO".to_owned()),
                    "duration_days": duration_text_to_days(&duration),
                    "quantity": 1,
                    "unit_price": unit_price.to_string(),
                }),
            });
        }
    }

    if has_permission(&claims, permissions::lab::orders::CREATE) {
        let labs = sqlx::query_as::<_, (Uuid, Uuid, String, Option<String>, DateTime<Utc>)>(
            "SELECT lo.id, lo.test_id, COALESCE(lt.name, '?'), lo.priority, lo.created_at \
             FROM lab_orders lo \
             LEFT JOIN lab_test_catalog lt ON lt.id = lo.test_id \
             WHERE lo.tenant_id = $1 AND lo.encounter_id = $2 \
             ORDER BY lo.created_at DESC LIMIT 20",
        )
        .bind(claims.tenant_id)
        .bind(prev_id)
        .fetch_all(&mut *tx)
        .await?;

        for (id, test_id, name, priority, created_at) in labs {
            out.push(CarryForwardItem {
                kind: "lab",
                label: name,
                source_encounter_id: prev_id,
                source_order_id: id,
                created_at,
                item: json!({
                    "kind": "lab",
                    "test_id": test_id,
                    "priority": priority,
                }),
            });
        }
    }

    if has_permission(&claims, permissions::radiology::orders::CREATE) {
        let rads = sqlx::query_as::<_, (Uuid, Uuid, String, Option<String>, DateTime<Utc>)>(
            "SELECT ro.id, ro.modality_id, COALESCE(rm.name, '?'), ro.body_part, ro.created_at \
             FROM radiology_orders ro \
             LEFT JOIN radiology_modalities rm ON rm.id = ro.modality_id \
             WHERE ro.tenant_id = $1 AND ro.encounter_id = $2 \
             ORDER BY ro.created_at DESC LIMIT 10",
        )
        .bind(claims.tenant_id)
        .bind(prev_id)
        .fetch_all(&mut *tx)
        .await?;

        for (id, modality_id, name, body_part, created_at) in rads {
            out.push(CarryForwardItem {
                kind: "radiology",
                label: name,
                source_encounter_id: prev_id,
                source_order_id: id,
                created_at,
                item: json!({
                    "kind": "radiology",
                    "modality_id": modality_id,
                    "body_part": body_part,
                }),
            });
        }
    }

    tx.commit().await?;
    Ok(Json(out))
}

// ══════════════════════════════════════════════════════════
//  Drafts CRUD
// ══════════════════════════════════════════════════════════

pub async fn get_draft(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(encounter_id): Path<Uuid>,
) -> Result<Json<Option<OrderBasketDraft>>, AppError> {
    require_permission(&claims, permissions::order_basket::DRAFT)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;
    ensure_encounter_exists_in_tx(&mut tx, &claims.tenant_id, &encounter_id).await?;

    let draft = sqlx::query_as::<_, OrderBasketDraft>(
        "SELECT * FROM order_basket_drafts \
         WHERE tenant_id = $1 AND encounter_id = $2 AND owner_user_id = $3",
    )
    .bind(claims.tenant_id)
    .bind(encounter_id)
    .bind(claims.sub)
    .fetch_optional(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(draft))
}

async fn ensure_encounter_patient_in_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: &Uuid,
    encounter_id: &Uuid,
    patient_id: &Uuid,
) -> Result<(), AppError> {
    let encounter_patient_id = sqlx::query_scalar::<_, Uuid>(
        "SELECT patient_id FROM encounters WHERE id = $1 AND tenant_id = $2",
    )
    .bind(encounter_id)
    .bind(tenant_id)
    .fetch_optional(&mut **tx)
    .await?
    .ok_or(AppError::NotFound)?;

    if &encounter_patient_id != patient_id {
        return Err(AppError::BadRequest(
            "encounter does not belong to patient".to_owned(),
        ));
    }

    Ok(())
}

async fn ensure_encounter_exists_in_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: &Uuid,
    encounter_id: &Uuid,
) -> Result<(), AppError> {
    let exists = sqlx::query_scalar::<_, bool>(
        "SELECT EXISTS(SELECT 1 FROM encounters WHERE id = $1 AND tenant_id = $2)",
    )
    .bind(encounter_id)
    .bind(tenant_id)
    .fetch_one(&mut **tx)
    .await?;

    if !exists {
        return Err(AppError::NotFound);
    }

    Ok(())
}

pub async fn save_draft(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(encounter_id): Path<Uuid>,
    Json(body): Json<SaveDraftRequest>,
) -> Result<Json<OrderBasketDraft>, AppError> {
    require_permission(&claims, permissions::order_basket::DRAFT)?;

    if body.items.len() > MAX_BASKET_ITEMS {
        return Err(AppError::BadRequest(format!(
            "draft exceeds {MAX_BASKET_ITEMS}-item limit"
        )));
    }
    require_basket_item_permissions(&claims, &body.items)?;
    let items_json = serde_json::to_value(&body.items)
        .map_err(|e| AppError::Internal(format!("items serialize: {e}")))?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;
    ensure_encounter_exists_in_tx(&mut tx, &claims.tenant_id, &encounter_id).await?;

    let draft = sqlx::query_as::<_, OrderBasketDraft>(
        "INSERT INTO order_basket_drafts \
         (tenant_id, encounter_id, owner_user_id, items, notes) \
         VALUES ($1, $2, $3, $4, $5) \
         ON CONFLICT (tenant_id, encounter_id, owner_user_id) WHERE deleted_at IS NULL \
         DO UPDATE SET items = EXCLUDED.items, notes = EXCLUDED.notes \
         RETURNING *",
    )
    .bind(claims.tenant_id)
    .bind(encounter_id)
    .bind(claims.sub)
    .bind(items_json)
    .bind(body.notes.as_deref())
    .fetch_one(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(draft))
}

pub async fn delete_draft(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Path(encounter_id): Path<Uuid>,
) -> Result<Json<Value>, AppError> {
    require_permission(&claims, permissions::order_basket::DRAFT)?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;
    ensure_encounter_exists_in_tx(&mut tx, &claims.tenant_id, &encounter_id).await?;

    sqlx::query(
        "DELETE FROM order_basket_drafts \
         WHERE tenant_id = $1 AND encounter_id = $2 AND owner_user_id = $3",
    )
    .bind(claims.tenant_id)
    .bind(encounter_id)
    .bind(claims.sub)
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(Json(json!({ "deleted": true })))
}

// ══════════════════════════════════════════════════════════
//  Item dispatch (calls each module's `_in_tx` sibling)
// ══════════════════════════════════════════════════════════

struct ItemResult {
    order_type: String,
    order_id: Uuid,
}

/// Places one item inside its own savepoint, so a failed item leaves the
/// transaction usable for the error to be reported.
async fn dispatch_item_with_savepoint(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    departments: &Departments,
    claims: &Claims,
    encounter_id: &Uuid,
    patient_id: &Uuid,
    item: &BasketItem,
) -> Result<ItemResult, AppError> {
    sqlx::query("SAVEPOINT order_basket_item")
        .execute(&mut **tx)
        .await?;

    match dispatch_item(tx, departments, claims, encounter_id, patient_id, item).await {
        Ok(result) => {
            sqlx::query("RELEASE SAVEPOINT order_basket_item")
                .execute(&mut **tx)
                .await?;
            Ok(result)
        }
        Err(error) => {
            match sqlx::query("ROLLBACK TO SAVEPOINT order_basket_item")
                .execute(&mut **tx)
                .await
            {
                Ok(_) => {
                    if let Err(release_error) = sqlx::query("RELEASE SAVEPOINT order_basket_item")
                        .execute(&mut **tx)
                        .await
                    {
                        tracing::warn!(
                            error = %release_error,
                            item_error = %error,
                            "failed to release order-basket item savepoint after rollback"
                        );
                    }
                }
                Err(rollback_error) => {
                    tracing::warn!(
                        error = %rollback_error,
                        item_error = %error,
                        "failed to roll back order-basket item savepoint"
                    );
                }
            }
            Err(error)
        }
    }
}

/// Places one item: through the department that takes it, or, for a drug, as
/// a prescription on the visit.
async fn dispatch_item(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    departments: &Departments,
    claims: &Claims,
    encounter_id: &Uuid,
    patient_id: &Uuid,
    item: &BasketItem,
) -> Result<ItemResult, AppError> {
    let at = departments::OrderFor {
        claims,
        encounter_id: *encounter_id,
        patient_id: *patient_id,
    };
    if let Some(placed) = departments.place(tx, at, item).await {
        let (order_type, order_id) = placed?;
        return Ok(ItemResult {
            order_type: order_type.to_owned(),
            order_id,
        });
    }
    match item {
        BasketItem::Radiology(it) => {
            let req = medbrains_radiology::CreateOrderRequest {
                patient_id: *patient_id,
                encounter_id: Some(*encounter_id),
                modality_id: it.modality_id,
                body_part: it.body_part.clone(),
                body_part_code: it.body_part_code.clone(),
                body_part_laterality: it.body_part_laterality,
                clinical_indication: it.clinical_indication.clone(),
                priority: it.priority.clone(),
                scheduled_at: it.scheduled_at.clone(),
                notes: it.notes.clone(),
                contrast_required: it.contrast_required,
                pregnancy_checked: it.pregnancy_checked,
                patient_pregnant: it.patient_pregnant,
                allergy_flagged: it.allergy_flagged,
                exam_id: it.exam_id,
                is_dummy: None,
            };
            let order = medbrains_radiology::create_order_in_tx_with_options(
                tx,
                claims,
                &req,
                medbrains_radiology::CreateOrderOptions { auto_bill: false },
            )
            .await?;
            Ok(ItemResult {
                order_type: "radiology".to_owned(),
                order_id: order.id,
            })
        }
        BasketItem::Diet(it) => {
            let req = medbrains_diet::CreateDietOrderRequest {
                patient_id: *patient_id,
                admission_id: Some(*encounter_id),
                template_id: it.template_id,
                diet_type: it.diet_type.clone(),
                special_instructions: it.special_instructions.clone(),
                allergies_flagged: None,
                is_npo: it.is_npo,
                npo_reason: None,
                start_date: it.start_date.clone(),
                end_date: it.end_date.clone(),
                calories_target: None,
                protein_g: None,
                carbs_g: None,
                fat_g: None,
                preferences: None,
            };
            let order = medbrains_diet::create_diet_order_in_tx(tx, claims, &req).await?;
            Ok(ItemResult {
                order_type: "diet".to_owned(),
                order_id: order.id,
            })
        }
        BasketItem::Drug(it) => {
            let prescription_id = create_prescription_from_basket_drug_in_tx(
                tx,
                claims,
                encounter_id,
                patient_id,
                it,
            )
            .await?;
            Ok(ItemResult {
                order_type: "prescription".to_owned(),
                order_id: prescription_id,
            })
        }
        BasketItem::Procedure(_) => Err(AppError::BadRequest(
            "procedure orders via basket — Phase 2".to_owned(),
        )),
        BasketItem::Referral(_) => Err(AppError::BadRequest(
            "referral orders via basket — Phase 2".to_owned(),
        )),
        BasketItem::Lab(_) => Err(AppError::Internal(
            "a department order was not placed".to_owned(),
        )),
    }
}

async fn create_prescription_from_basket_drug_in_tx(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    claims: &Claims,
    encounter_id: &Uuid,
    patient_id: &Uuid,
    item: &BasketDrugItem,
) -> Result<Uuid, AppError> {
    let encounter_type = sqlx::query_scalar::<_, Option<String>>(
        "SELECT encounter_type::text FROM encounters WHERE id = $1 AND tenant_id = $2",
    )
    .bind(encounter_id)
    .bind(claims.tenant_id)
    .fetch_optional(&mut **tx)
    .await?
    .flatten()
    .unwrap_or_else(|| "opd".to_owned());
    let source = match encounter_type.as_str() {
        "ipd" => "ipd",
        "emergency" => "emergency",
        _ => "opd",
    };
    let duration = item
        .duration_days
        .filter(|days| *days > 0)
        .map_or_else(|| "as advised".to_owned(), |days| format!("{days} days"));
    let notes = basket_drug_prescription_notes(item);
    let instructions = basket_drug_prescription_instructions(item);

    let prescription_id: Uuid = sqlx::query_scalar(
        "INSERT INTO prescriptions (tenant_id, encounter_id, doctor_id, patient_id, notes) \
         VALUES ($1, $2, $3, $4, $5) RETURNING id",
    )
    .bind(claims.tenant_id)
    .bind(encounter_id)
    .bind(claims.sub)
    .bind(patient_id)
    .bind(notes.as_deref())
    .fetch_one(&mut **tx)
    .await?;

    sqlx::query(
        "INSERT INTO prescription_items \
         (tenant_id, prescription_id, drug_name, dosage, frequency, duration, \
          route, instructions, catalog_item_id) \
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9)",
    )
    .bind(claims.tenant_id)
    .bind(prescription_id)
    .bind(&item.drug_name)
    .bind(&item.dose)
    .bind(&item.frequency)
    .bind(&duration)
    .bind(&item.route)
    .bind(instructions.as_deref())
    .bind(item.drug_id)
    .execute(&mut **tx)
    .await?;

    // The same stewardship and formulary rules as OPD prescribing: a Reserve
    // antibiotic raises a stewardship request and a non-formulary medicine is
    // justified — both from the line's indication — or the basket is refused.
    let line = medbrains_opd::PrescriptionItemInput {
        drug_name: item.drug_name.clone(),
        dosage: item.dose.clone(),
        frequency: item.frequency.clone(),
        duration: duration.clone(),
        route: Some(item.route.clone()),
        instructions: instructions.clone(),
        catalog_item_id: Some(item.drug_id),
        buy_outside: false,
    };
    medbrains_opd::rx_policy::enforce_rx_policy(
        tx,
        claims,
        &medbrains_opd::rx_policy::RxPolicy {
            patient_id: *patient_id,
            doctor_id: claims.sub,
            prescription_id,
            items: std::slice::from_ref(&line),
            stewardship_indication: item.indication.as_deref(),
            non_formulary_reason: item.indication.as_deref(),
        },
    )
    .await?;

    sqlx::query(
        "INSERT INTO pharmacy_prescriptions \
         (tenant_id, prescription_id, patient_id, encounter_id, doctor_id, source, status, priority) \
         VALUES ($1, $2, $3, $4, $5, $6, 'pending_review', $7) \
         ON CONFLICT DO NOTHING",
    )
    .bind(claims.tenant_id)
    .bind(prescription_id)
    .bind(patient_id)
    .bind(encounter_id)
    .bind(claims.sub)
    .bind(source)
    .bind(basket_drug_priority(item))
    .execute(&mut **tx)
    .await?;

    Ok(prescription_id)
}

fn basket_drug_priority(item: &BasketDrugItem) -> &'static str {
    if item.frequency.eq_ignore_ascii_case("STAT") {
        "stat"
    } else {
        "normal"
    }
}

fn duration_text_to_days(duration: &str) -> Option<i32> {
    let duration = duration.trim();
    if duration.is_empty() {
        return None;
    }
    let digits = duration
        .chars()
        .skip_while(|ch| !ch.is_ascii_digit())
        .take_while(char::is_ascii_digit)
        .collect::<String>();
    let value = digits.parse::<i32>().ok().filter(|days| *days > 0)?;
    let lower = duration.to_ascii_lowercase();
    if lower.contains("week") {
        Some(value.saturating_mul(7))
    } else if lower.contains("month") {
        Some(value.saturating_mul(30))
    } else {
        Some(value)
    }
}

fn basket_drug_prescription_notes(item: &BasketDrugItem) -> Option<String> {
    let mut parts = Vec::new();
    if let Some(indication) = item
        .indication
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        parts.push(format!("Indication: {indication}"));
    }
    if let Some(serial) = item
        .schedule_x_serial
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        parts.push(format!("Schedule X serial: {serial}"));
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("; "))
    }
}

fn basket_drug_prescription_instructions(item: &BasketDrugItem) -> Option<String> {
    let mut parts = Vec::new();
    if let Some(instructions) = item
        .instructions
        .as_deref()
        .map(str::trim)
        .filter(|value| !value.is_empty())
    {
        parts.push(instructions.to_owned());
    }
    if item.quantity > 0 {
        parts.push(format!("Requested pharmacy quantity: {}", item.quantity));
    }
    if parts.is_empty() {
        None
    } else {
        Some(parts.join("; "))
    }
}

// ══════════════════════════════════════════════════════════
//  CDS composer — runs existing rules across the whole basket
// ══════════════════════════════════════════════════════════
//
// Phase 1 rules:
//   - DUPLICATE_LAB_TODAY     (WARN)  — patient has same test ordered today
//   - SCHEDULE_X_REQUIRES_PAPER (BLOCK) — schedule X drug missing paper serial
//   - MAX_BASKET_ITEMS        (WARN)  — soft warn near limit
//
// Drug-drug interaction, drug-allergy, dose-range, LASA, renal, pregnancy
// rules will be plugged in here when the existing CDS engine surface is
// wired up. They are stubbed below — composer is in place, rules drop in.

async fn run_basket_checks(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: &Uuid,
    patient_id: &Uuid,
    items: &[BasketItem],
) -> Result<Vec<BasketWarning>, AppError> {
    let mut warnings = Vec::new();

    // Rule: duplicate lab test ordered today
    for (idx, item) in items.iter().enumerate() {
        if let BasketItem::Lab(it) = item {
            let count: (i64,) = sqlx::query_as(
                "SELECT COUNT(*)::bigint FROM lab_orders \
                 WHERE tenant_id = $1 AND patient_id = $2 AND test_id = $3 \
                   AND COALESCE(order_date, created_at)::date = current_date",
            )
            .bind(tenant_id)
            .bind(patient_id)
            .bind(it.test_id)
            .fetch_one(&mut **tx)
            .await?;
            if count.0 > 0 {
                warnings.push(BasketWarning {
                    code: "DUPLICATE_LAB_TODAY".to_owned(),
                    severity: WarningSeverity::Warn,
                    message: format!(
                        "Lab test already ordered for this patient today ({} existing)",
                        count.0
                    ),
                    refs: vec![idx],
                    detail: Some(json!({ "existing_count": count.0 })),
                });
            }
        }
    }

    // Rule: duplicate medication inside the current basket
    for (left_idx, left_item) in items.iter().enumerate() {
        let BasketItem::Drug(left) = left_item else {
            continue;
        };
        for (right_idx, right_item) in items.iter().enumerate().skip(left_idx + 1) {
            let BasketItem::Drug(right) = right_item else {
                continue;
            };
            if left.drug_id == right.drug_id {
                warnings.push(BasketWarning {
                    code: "DUPLICATE_MEDICATION_IN_BASKET".to_owned(),
                    severity: WarningSeverity::Block,
                    message: format!(
                        "{} appears more than once in this order basket",
                        left.drug_name
                    ),
                    refs: vec![left_idx, right_idx],
                    detail: Some(json!({ "drug_id": left.drug_id })),
                });
            }
        }
    }

    let drug_safety_inputs = items
        .iter()
        .enumerate()
        .filter_map(|(idx, item)| {
            let BasketItem::Drug(drug) = item else {
                return None;
            };
            Some((
                idx,
                medbrains_pharmacy::MedicationSafetyItem {
                    catalog_item_id: Some(drug.drug_id),
                    drug_name: drug.drug_name.clone(),
                    quantity: drug.quantity,
                },
            ))
        })
        .collect::<Vec<_>>();
    if !drug_safety_inputs.is_empty() {
        let safety_items = drug_safety_inputs
            .iter()
            .map(|(_, item)| item.clone())
            .collect::<Vec<_>>();
        let drug_warnings = medbrains_pharmacy::evaluate_medication_safety_in_tx(
            tx,
            tenant_id,
            patient_id,
            &safety_items,
        )
        .await?;
        for warning in drug_warnings {
            let item_idx = drug_safety_inputs
                .iter()
                .find(|(_, item)| {
                    item.catalog_item_id == warning.catalog_item_id
                        && item.drug_name == warning.drug_name
                })
                .map(|(idx, _)| *idx)
                .unwrap_or(0);
            warnings.push(BasketWarning {
                code: warning.code,
                severity: match warning.severity {
                    medbrains_pharmacy::MedicationSafetySeverity::Warn => WarningSeverity::Warn,
                    medbrains_pharmacy::MedicationSafetySeverity::Block => WarningSeverity::Block,
                },
                message: warning.message,
                refs: vec![item_idx],
                detail: Some(warning.detail),
            });
        }
    }

    // Rule: Schedule X drug requires paper serial number
    for (idx, item) in items.iter().enumerate() {
        if let BasketItem::Drug(it) = item {
            let row = sqlx::query!(
                r#"
                SELECT drug_schedule
                FROM pharmacy_catalog
                WHERE id = $1 AND tenant_id = $2
                "#,
                it.drug_id,
                *tenant_id
            )
            .fetch_optional(&mut **tx)
            .await?;
            if let Some(row) = row
                && let Some(schedule) = row.drug_schedule
                && schedule.eq_ignore_ascii_case("X")
                && it.schedule_x_serial.is_none()
            {
                warnings.push(BasketWarning {
                    code: "SCHEDULE_X_REQUIRES_PAPER".to_owned(),
                    severity: WarningSeverity::Block,
                    message: format!(
                        "{} is Schedule X — paper Rx serial number required",
                        it.drug_name
                    ),
                    refs: vec![idx],
                    detail: Some(json!({ "drug_schedule": schedule })),
                });
            }
        }
    }

    // Soft warn near basket limit
    if items.len() >= MAX_BASKET_ITEMS - 5 {
        warnings.push(BasketWarning {
            code: "BASKET_NEAR_LIMIT".to_owned(),
            severity: WarningSeverity::Warn,
            message: format!(
                "basket has {} items (max {})",
                items.len(),
                MAX_BASKET_ITEMS
            ),
            refs: (0..items.len()).collect(),
            detail: None,
        });
    }

    Ok(warnings)
}

fn first_unacknowledged_block<'a>(
    warnings: &'a [BasketWarning],
    acks: &[WarningAck],
) -> Option<&'a BasketWarning> {
    warnings.iter().find(|w| {
        w.severity == WarningSeverity::Block
            && (!warning_is_overrideable(&w.code) || ack_for_warning(acks, &w.code).is_none())
    })
}

fn warning_is_overrideable(code: &str) -> bool {
    !matches!(code, "SCHEDULE_X_REQUIRES_PAPER")
        && medbrains_pharmacy::medication_safety_warning_is_overrideable(code)
}

fn ack_for_warning<'a>(acks: &'a [WarningAck], code: &str) -> Option<&'a str> {
    acks.iter()
        .find(|ack| ack.code == code && !ack.override_reason.trim().is_empty())
        .map(|ack| ack.override_reason.trim())
}

// ══════════════════════════════════════════════════════════
//  Post-sign side-effects via outbox
// ══════════════════════════════════════════════════════════

async fn queue_post_sign_side_effects(
    _state: &AppState,
    _claims: &Claims,
    _body: &SignBasketRequest,
    _created: &[CreatedOrderRef],
) -> Result<(), AppError> {
    // Placeholder — wires up once outbox helper signature stabilizes
    // across Sprint A (other chat) merge. For now the basket sign
    // commits cleanly and the SMS/notify is a no-op. Re-enable with:
    //
    //   medbrains_outbox::queue_in_tx(tx, OutboxRow {
    //     tenant_id: claims.tenant_id,
    //     aggregate_type: "order_basket_signature",
    //     aggregate_id: Some(signature_id),
    //     event_type: "sms.prescription_to_patient",
    //     payload: json!({ ... }),
    //     idempotency_key: Some(signature_id.to_string()),
    //   }).await?;
    Ok(())
}

/// order_basket routes, sending orders to the `departments` the server is
/// built with.
pub fn router(departments: Departments) -> axum::Router<AppState> {
    axum::Router::new()
        .route("/api/orders/basket/check", post(check_basket))
        .route("/api/orders/basket/sign", post(sign_basket))
        .route(
            "/api/orders/basket/drafts/{encounter_id}",
            get(get_draft).put(save_draft).delete(delete_draft),
        )
        .route("/api/orders/basket/preview-cost", post(preview_cost))
        .route(
            "/api/orders/basket/previous/{patient_id}",
            get(carry_forward),
        )
        .layer(Extension(departments))
}
