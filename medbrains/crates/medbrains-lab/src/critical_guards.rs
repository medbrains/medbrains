//! Critical-value acknowledgement and amendment safety guards (`M3-1`, `M3-2`).

use medbrains_core::lab::{LabOrder as Lo, LabOrderStatus as S, LabResult as Lr};
use medbrains_core::permissions::{nurse::vitals, opd::visit};
use medbrains_kernel::authz::require_any_permission;
use medbrains_server_core::{error::AppError as E, middleware::auth::Claims};
use sqlx::{PgConnection, Postgres, Transaction};
use uuid::Uuid;

use crate::reference_range::RefVerdict as V;
use crate::{AmendResultRequest as Am, auto_flag, patient_lab_band as band_of};

type Tx<'a> = Transaction<'a, Postgres>;
type Res<T = ()> = Result<T, E>;
type OptS = Option<String>;

/// Require clinician permission (`opd.visit.update` or `nurse.vitals.record`) to acknowledge alerts.
pub(crate) fn require_clinician_ack(cl: &Claims) -> Res {
    require_any_permission(cl, &[visit::UPDATE, vitals::RECORD]).map_err(Into::into)
}

/// Reject self-acknowledgement when the caller entered the critical result.
pub(crate) fn check_ack_actor(caller: Uuid, entered_by: Option<Uuid>) -> Res {
    if entered_by == Some(caller) {
        return Err(E::ForbiddenReason("Self-ack denied.".into()));
    }
    Ok(())
}

/// Require an order to be `completed` or `verified` before amending its results.
pub(crate) fn check_amend_status(status: S) -> Res {
    if matches!(status, S::Completed | S::Verified) {
        return Ok(());
    }
    Err(E::Conflict("Order not amendable.".into()))
}

/// Compute the effective flag for an amended result without losing critical bounds.
pub(crate) fn resolve_amended_flag(verdict: &V, req: Option<&str>) -> OptS {
    let crit = |f: &str| matches!(f, "critical_low" | "critical_high");
    let req = req.map(str::trim).filter(|f| !f.is_empty());
    match verdict {
        V::Flagged(auto) if crit(auto) => Some((*auto).to_owned()),
        V::Flagged(auto) => Some(req.filter(|r| crit(r)).unwrap_or(auto).to_owned()),
        V::InRange => Some(req.unwrap_or("normal").to_owned()),
        V::Unknown => req.map(str::to_owned),
    }
}

/// Compute `effective_flag` for an amended result using `auto_flag` and reference bands.
pub(crate) async fn eff_flag(tx: &mut Tx<'_>, lo: &Lo, lr: &Lr, am: &Am) -> Res<OptS> {
    let band = band_of(tx, lo.tenant_id, lo.patient_id).await?;
    let (param, val, unit) = (&lr.parameter_name, &am.amended_value, lr.unit.as_deref());
    let verdict = auto_flag(tx, lo.tenant_id, param, val, unit, &band).await?;
    Ok(resolve_amended_flag(&verdict, am.amended_flag.as_deref()))
}

/// Lock an unacknowledged critical alert `FOR UPDATE OF a` and reject self-acknowledgement.
pub(crate) async fn lock_and_guard_ack(
    db: &mut PgConnection,
    cl: &Claims,
    id: Uuid,
) -> Res<String> {
    let row = sqlx::query!(
        r#"SELECT a.value, lr.entered_by AS "entered_by?" FROM lab_critical_alerts a LEFT JOIN lab_results lr ON lr.id = a.result_id AND lr.tenant_id = a.tenant_id WHERE a.id = $1 AND a.tenant_id = $2 AND a.acknowledged_at IS NULL AND a.deleted_at IS NULL FOR UPDATE OF a"#,
        id, cl.tenant_id,
    ).fetch_optional(db).await?.ok_or(E::NotFound)?;
    check_ack_actor(cl.sub, row.entered_by)?;
    Ok(row.value)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn m3_1_and_m3_2_guards() {
        let (a, m, f) = (check_ack_actor, check_amend_status, resolve_amended_flag);
        let (t, d) = (Uuid::new_v4(), Uuid::new_v4());
        let (ch, cl, h) = ("critical_high", "critical_low", "high");
        assert!(matches!(a(t, Some(t)), Err(E::ForbiddenReason(_))) && a(d, Some(t)).is_ok());
        assert!(a(d, None).is_ok() && m(S::Completed).is_ok() && m(S::Verified).is_ok());
        let rej = |s| matches!(m(s), Err(E::Conflict(_)));
        assert!(rej(S::Ordered) && rej(S::SampleCollected));
        assert!(rej(S::Processing) && rej(S::Cancelled));
        let eq = |v, r, w| f(&v, r).as_deref() == w;
        assert!(eq(V::Flagged(ch), None, Some(ch)) && eq(V::Flagged(ch), Some("normal"), Some(ch)));
        assert!(eq(V::Flagged(cl), Some(" "), Some(cl)) && eq(V::Flagged(h), None, Some(h)));
        assert!(eq(V::Flagged(h), Some(ch), Some(ch)) && eq(V::InRange, None, Some("normal")));
        assert!(eq(V::Unknown, Some(cl), Some(cl)) && eq(V::Unknown, None, None));
    }
}
