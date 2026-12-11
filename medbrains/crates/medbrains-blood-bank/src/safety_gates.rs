//! Safety gates for blood returns, bedside hangs, and two-person clinical verification.

use medbrains_server_core::error::AppError::{self, BadRequest, Conflict, ForbiddenReason};
use medbrains_server_core::{middleware::auth::Claims, state::AppState};
use uuid::Uuid;

use crate::bedside_transfusion::StartTransfusionRequest as StartReq;
use crate::{InspectReturnRequest as InspectReq, tti};

type Tx<'a> = sqlx::Transaction<'a, sqlx::Postgres>;
type Res<T> = Result<T, AppError>;
type Ret = (Uuid, String, bool, bool, i32, Uuid, String, bool);

/// Open a tenant-scoped transaction and verify active qualified clinical staff verifiers.
pub(crate) async fn begin_tx(state: &AppState, tid: &Uuid, verifiers: &[Uuid]) -> Res<Tx<'static>> {
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, tid).await?;
    if !verifiers.is_empty() {
        require_verifiers(&mut tx, *tid, verifiers).await?;
    }
    Ok(tx)
}

/// Clinical refusal reason when inspecting a blood return for re-entry to `available` stock.
#[must_use]
pub fn return_refusal(s: &str, e: bool, t: Option<bool>, m: Option<i32>) -> Option<&'static str> {
    if !matches!(s, "issued" | "returned") {
        Some("Unit status cannot re-enter stock.")
    } else if e {
        Some("Cannot return an expired blood unit.")
    } else if t != Some(true) {
        Some("Temperature must be confirmed acceptable.")
    } else {
        (!m.is_some_and(|v| (0..=30).contains(&v))).then_some("Cold-chain 30-min limit exceeded.")
    }
}

/// Verify all verifier IDs belong to active, clinically qualified staff in `tid`.
pub(crate) async fn require_verifiers(tx: &mut Tx<'_>, tid: Uuid, ids: &[Uuid]) -> Res<()> {
    let mut u = ids.to_vec();
    u.sort_unstable();
    u.dedup();
    let sql = "SELECT COUNT(*) FROM users u LEFT JOIN roles r ON r.code=u.role::text AND r.tenant_id=u.tenant_id AND r.is_active AND r.deleted_at IS NULL \
      WHERE u.id=ANY($1) AND u.tenant_id=$2 AND u.is_active AND u.deleted_at IS NULL \
      AND (u.role::text IN ('doctor','nurse','blood_bank_tech','ot_staff') OR ((COALESCE(r.permissions,'[]'::jsonb)||COALESCE(u.access_matrix->'extra','[]'::jsonb)) \
      ?| ARRAY['nurse.transfusion.administer','blood_bank.transfusion.create'] AND NOT COALESCE(u.access_matrix->'denied','[]'::jsonb) ?| ARRAY['nurse.transfusion.administer','blood_bank.transfusion.create']))";
    let n: i64 = sqlx::query_scalar(sql)
        .bind(&u)
        .bind(tid)
        .fetch_one(&mut **tx)
        .await?;
    (usize::try_from(n).unwrap_or(0) == u.len())
        .then_some(())
        .ok_or_else(|| BadRequest("Verifiers must be active clinical staff.".into()))
}

/// Guard bedside transfusion start: unit status, single-hang uniqueness, and clinical verifier.
pub(crate) async fn check_bedside(tx: &mut Tx<'_>, tid: Uuid, st: &str, b: &StartReq) -> Res<()> {
    if !matches!(st, "issued" | "transfused") {
        return Err(Conflict(format!("Unit is '{st}' and cannot be hung.")));
    }
    let q = "SELECT EXISTS(SELECT 1 FROM transfusions WHERE tenant_id=$1 AND upper(btrim(bag_number))=upper($2) AND deleted_at IS NULL)";
    let hung: bool = sqlx::query_scalar(q)
        .bind(tid)
        .bind(b.bag_number.trim())
        .fetch_one(&mut **tx)
        .await?;
    if hung {
        return Err(Conflict("This blood bag has already been hung.".into()));
    }
    require_verifiers(tx, tid, &[b.product_verified_by_id]).await
}

/// Lock return + component `FOR UPDATE`, enforce maker-checker, and restock if accepted and safe.
pub(crate) async fn guard_return(tx: &mut Tx<'_>, c: &Claims, id: Uuid, b: &InspectReq) -> Res<()> {
    if !matches!(b.status.as_str(), "inspecting" | "accepted" | "rejected") {
        return Err(BadRequest("Invalid return inspection status.".into()));
    }
    let sql = "SELECT r.component_id, r.status::text, COALESCE(r.returned_by=$3,false) OR ($4='accepted' AND COALESCE(c.issued_by=$3,false)), \
      COALESCE($5,r.temperature_acceptable,false), COALESCE(r.time_out_minutes,-1), c.donation_id, c.status::text, c.expiry_at<=now() \
      FROM bb_blood_returns r JOIN blood_components c ON c.id=r.component_id AND c.tenant_id=r.tenant_id AND c.deleted_at IS NULL \
      WHERE r.id=$1 AND r.tenant_id=$2 AND r.deleted_at IS NULL FOR UPDATE OF r, c";
    let r: Ret = sqlx::query_as(sql)
        .bind(id)
        .bind(c.tenant_id)
        .bind(c.sub)
        .bind(&b.status)
        .bind(b.temperature_acceptable)
        .fetch_optional(&mut **tx)
        .await?
        .ok_or(AppError::NotFound)?;
    if !matches!(r.1.as_str(), "requested" | "inspecting") {
        return Err(Conflict(format!("Blood return is already '{}'.", r.1)));
    }
    if r.2 {
        return Err(ForbiddenReason("Another staff member must approve.".into()));
    }
    if b.status != "accepted" {
        return Ok(());
    }
    if let Some(m) = return_refusal(&r.6, r.7, Some(r.3), Some(r.4)) {
        return Err(Conflict(m.into()));
    }
    tti::require_tti_cleared(tx, c.tenant_id, r.5).await?;
    let u = "UPDATE blood_components SET status='available'::blood_bag_status, issued_to_patient=NULL, issued_at=NULL, issued_by=NULL, updated_at=now() WHERE id=$1 AND tenant_id=$2";
    sqlx::query(u)
        .bind(r.0)
        .bind(c.tenant_id)
        .execute(&mut **tx)
        .await?;
    Ok(())
}
