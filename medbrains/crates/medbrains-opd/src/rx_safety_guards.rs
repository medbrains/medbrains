//! Safety and authority guards for OPD prescribing (`M1-1`, `M1-2`) and admission (`M1-4`).

use medbrains_core::{
    allergy::find_conflicts, consultation::Prescription, encounter::Encounter, ipd::Admission,
    permissions::opd::visit, rx_refills::RefillTerms,
};
use medbrains_health_services::interactions::alerts_for_drugs;
use medbrains_kernel::{self as kernel, audit::AuditEntry};
use medbrains_server_core::{
    clinical_credential::enforce_prescriber_credential, error::AppError as E,
    middleware::auth::Claims,
};
use medbrains_telehealth::cds::{DoseCheckItem, dose_alerts_for_items};
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

use crate::{PrescriptionItemInput as Item, UpdatePrescriptionRequest as Upd, rx_terms};

type Tx<'a> = Transaction<'a, Postgres>;
type Res<T = ()> = Result<T, E>;
type F4 = [Vec<String>; 4];
type Bed = (Uuid, Option<Uuid>);

/// Check `order_mode` authority; returns whether `doctor_id` needs an active `doctor_profiles` row.
pub(crate) fn check_create_mode(mode: &str, can_rx: bool, bypass: bool) -> Res<bool> {
    match (mode == "written", can_rx) {
        (false, _) => Ok(true),
        (true, false) => Err(E::ForbiddenReason("Verbal/telephone orders only.".into())),
        (true, true) => Ok(!bypass),
    }
}

/// Restrict nurse callers lacking `opd.visit.update` to their own unsigned verbal/telephone drafts.
pub(crate) fn nurse_edit_ok(can_rx: bool, md: &str, by: Option<Uuid>, sg: bool, me: Uuid) -> Res {
    if can_rx || (matches!(md, "verbal" | "telephone") && by == Some(me) && !sg) {
        return Ok(());
    }
    Err(E::ForbiddenReason("Own unsigned drafts only.".into()))
}

/// Reject prescription edits on completed or cancelled encounters.
pub(crate) fn check_encounter_open(status: &str) -> Res {
    if matches!(status, "completed" | "cancelled") {
        return Err(E::Conflict("Encounter is closed.".into()));
    }
    Ok(())
}

/// Verify prescriber permission and active `doctor_profiles` row for `create_prescription`.
pub(crate) async fn verify_prescriber(tx: &mut Tx<'_>, cl: &Claims, md: &str, doc: Uuid) -> Res {
    let can_rx = kernel::authz::require_permission(cl, visit::UPDATE).is_ok();
    if !check_create_mode(md, can_rx, kernel::authz::is_bypass_role(cl))? {
        return Ok(());
    }
    let ok = sqlx::query_scalar!(
        r#"SELECT EXISTS(SELECT 1 FROM doctor_profiles dp JOIN users u ON u.id = dp.user_id AND u.tenant_id = dp.tenant_id WHERE dp.tenant_id = $1 AND dp.user_id = $2 AND dp.is_active AND dp.deleted_at IS NULL AND u.is_active AND u.deleted_at IS NULL) AS "exists!""#,
        cl.tenant_id, doc,
    ).fetch_one(&mut **tx).await?;
    match (ok, md == "written") {
        (true, _) => Ok(()),
        (false, true) => Err(E::ForbiddenReason("Active doctor required.".into())),
        (false, false) => Err(E::BadRequest("Ordering doctor inactive.".into())),
    }
}

/// Collect dose-max, allergy, major DDI, and therapeutic-duplication findings for edited items.
async fn findings(tx: &mut Tx<'_>, tid: Uuid, pid: Uuid, items: &[Item]) -> Res<F4> {
    let mut di = Vec::with_capacity(items.len());
    for i in items {
        let (dn, ds, fq) = (i.drug_name.clone(), i.dosage.clone(), i.frequency.clone());
        di.push(DoseCheckItem {
            drug_name: dn,
            dosage: ds,
            frequency: fq,
            catalog_item_id: i.catalog_item_id,
        });
    }
    let drugs: Vec<_> = items.iter().map(|i| i.drug_name.clone()).collect();
    let cids: Vec<_> = items.iter().filter_map(|i| i.catalog_item_id).collect();
    let d = dose_alerts_for_items(tx, tid, &di).await?;
    let dose = d.into_iter().map(|a| a.drug_name).collect();
    let al = sqlx::query_scalar!(
        "SELECT allergen_name FROM patient_allergies WHERE tenant_id = $1 AND patient_id = $2 AND is_active AND deleted_at IS NULL AND allergy_type = 'drug'",
        tid, pid,
    ).fetch_all(&mut **tx).await?;
    let al = find_conflicts(&drugs, &al);
    let al = al.into_iter().map(|c| c.drug_name).collect();
    let ddi = alerts_for_drugs(tx, tid, &drugs).await?;
    let maj = |s: &str| matches!(s, "major" | "contraindicated");
    let ddi = ddi.into_iter().filter(|i| maj(&i.severity));
    let ddi = ddi.map(|i| i.drug_a).collect();
    let dups = if cids.len() > 1 {
        sqlx::query_scalar!(
            r#"SELECT lower(COALESCE(NULLIF(p.generic_name, ''), NULLIF(p.inn_name, ''), p.name)) AS "ing!" FROM unnest($2::uuid[]) AS u(cid) JOIN pharmacy_catalog p ON p.id = u.cid AND p.tenant_id = $1 GROUP BY 1 HAVING COUNT(*) > 1"#,
            tid, &cids,
        ).fetch_all(&mut **tx).await?
    } else {
        Vec::new()
    };
    Ok([dose, al, ddi, dups])
}

/// Enforce override reasons on safety findings and log each applied override to audit.
async fn enforce(tx: &mut Tx<'_>, cl: &Claims, rx: &Prescription, up: &Upd, f4: F4) -> Res {
    let keys = ["dose", "allergy", "interaction", "duplicate"];
    let (r0, r1) = (&up.dose_override_reason, &up.allergy_override_reason);
    let r2 = &up.interaction_override_reason;
    let r3 = &up.duplicate_override_reason;
    for ((key, opt), list) in keys.into_iter().zip([r0, r1, r2, r3]).zip(f4) {
        if !list.is_empty() {
            let Some(why) = opt.as_deref().map(str::trim).filter(|s| !s.is_empty()) else {
                let msg = format!("{key}: {}. Override required.", list.join("; "));
                return Err(E::BadRequest(msg));
            };
            let act = format!("prescription.{key}_override");
            let val = serde_json::json!({ "prescription_id": rx.id, "override_reason": why, "findings": list });
            let entry = AuditEntry {
                tenant_id: cl.tenant_id,
                user_id: Some(cl.sub),
                action: &act,
                entity_type: "prescription",
                entity_id: Some(rx.id),
                old_values: None,
                new_values: Some(&val),
                ip_address: None,
            };
            kernel::audit::append(tx, &entry).await?;
        }
    }
    Ok(())
}

/// Lock the prescription and enforce M1-1 and M1-2 guards before applying an edit.
pub(crate) async fn guard_rx_update(tx: &mut Tx<'_>, cl: &Claims, id: Uuid, up: &Upd) -> Res {
    let tid = cl.tenant_id;
    let rx = sqlx::query_as::<_, Prescription>(
        "SELECT * FROM prescriptions WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL FOR UPDATE",
    ).bind(id).bind(tid).fetch_optional(&mut **tx).await?.ok_or(E::NotFound)?;
    let can_rx = kernel::authz::require_permission(cl, visit::UPDATE).is_ok();
    let (mode, by, signed) = (&rx.order_mode, rx.transcribed_by, rx.is_signed);
    nurse_edit_ok(can_rx, mode, by, signed, cl.sub)?;
    let enc = sqlx::query!(
        r#"SELECT patient_id, status::text AS "status!" FROM encounters WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL FOR SHARE"#,
        rx.encounter_id, tid,
    ).fetch_optional(&mut **tx).await?.ok_or(E::NotFound)?;
    check_encounter_open(&enc.status)?;
    let cred = up.credential_override_reason.as_deref();
    enforce_prescriber_credential(tx, tid, rx.doctor_id, cred, "prescribe").await?;
    let found = findings(tx, tid, enc.patient_id, &up.items).await?;
    enforce(tx, cl, &rx, up, found).await?;
    let cids: Vec<_> = up.items.iter().filter_map(|i| i.catalog_item_id).collect();
    let terms = RefillTerms {
        refills: rx.repeats_allowed,
        interval_days: rx.repeat_interval_days,
        valid_until: rx.valid_until,
    };
    rx_terms::check_refill_terms(tx, cl, terms, &cids, rx.order_mode != "written").await
}

/// Lock the OPD encounter `FOR UPDATE` and serialize admissions per `(tenant_id, patient_id)`.
pub(crate) async fn lock_opd_admission(tx: &mut Tx<'_>, tid: Uuid, eid: Uuid) -> Res<Encounter> {
    let enc = sqlx::query_as::<_, Encounter>(
        "SELECT * FROM encounters WHERE id = $1 AND tenant_id = $2 AND deleted_at IS NULL FOR UPDATE",
    ).bind(eid).bind(tid).fetch_optional(&mut **tx).await?.ok_or(E::NotFound)?;
    sqlx::query!(
        "SELECT pg_advisory_xact_lock(hashtextextended('patient_admission:' || ($1::uuid)::text || ':' || ($2::uuid)::text, 0))",
        tid, enc.patient_id,
    ).execute(&mut **tx).await?;
    Ok(enc)
}

/// Atomically occupy a `vacant_clean`, unreserved bed or return `409 Conflict`.
pub(crate) async fn occupy_bed(tx: &mut Tx<'_>, cl: &Claims, bed: Bed, adm: &Admission) -> Res {
    let ok = sqlx::query_scalar!(
        r#"UPDATE bed_states SET status = 'occupied'::bed_status, patient_id = $5, ward_id = COALESCE($3, ward_id), admission_id = $4, changed_by = $6, changed_at = NOW() WHERE location_id = $1 AND tenant_id = $2 AND deleted_at IS NULL AND admission_id IS NULL AND status = 'vacant_clean'::bed_status AND NOT EXISTS (SELECT 1 FROM bed_reservations br WHERE br.tenant_id = $2 AND br.bed_id = $1 AND br.deleted_at IS NULL AND br.status IN ('active', 'confirmed') AND br.reserved_until > NOW() AND br.patient_id <> $5) RETURNING location_id"#,
        bed.0, cl.tenant_id, bed.1, adm.id, adm.patient_id, cl.sub,
    ).fetch_optional(&mut **tx).await?;
    ok.map_or_else(|| Err(E::Conflict("Bed not vacant.".into())), |_| Ok(()))
}

/// Close open `opd_queues` rows for `encounter_id` inside the admission transaction.
pub(crate) async fn close_opd_queues(tx: &mut Tx<'_>, tid: Uuid, eid: Uuid) -> Res {
    sqlx::query!(
        r#"UPDATE opd_queues SET status = 'completed'::queue_status, completed_at = COALESCE(completed_at, NOW()), updated_at = NOW() WHERE encounter_id = $1 AND tenant_id = $2 AND deleted_at IS NULL AND status IN ('waiting'::queue_status, 'called'::queue_status, 'in_consultation'::queue_status)"#,
        eid, tid,
    ).execute(&mut **tx).await?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn m1_1_and_m1_2_guards() {
        let (cm, ne, eo) = (check_create_mode, nurse_edit_ok, check_encounter_open);
        let forb = cm("written", false, false);
        assert!(matches!(forb, Err(E::ForbiddenReason(_))));
        let ok = |m, rx, bp, w| cm(m, rx, bp).ok() == Some(w);
        assert!(ok("written", true, false, true) && ok("written", true, true, false));
        assert!(ok("verbal", false, false, true) && ok("telephone", false, false, true));
        let (n, o) = (Uuid::new_v4(), Uuid::new_v4());
        let yes = |rx, m, by, s| ne(rx, m, by, s, n).is_ok();
        let no = |m, by, s| matches!(ne(false, m, by, s, n), Err(E::ForbiddenReason(_)));
        assert!(yes(false, "verbal", Some(n), false) && yes(false, "telephone", Some(n), false));
        assert!(yes(true, "written", None, true) && no("written", Some(n), false));
        assert!(no("verbal", Some(o), false) && no("verbal", None, false));
        assert!(no("verbal", Some(n), true) && no("telephone", Some(n), true));
        assert!(eo("open").is_ok() && matches!(eo("completed"), Err(E::Conflict(_))));
        assert!(matches!(eo("cancelled"), Err(E::Conflict(_))));
    }
}
