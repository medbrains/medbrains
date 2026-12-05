use medbrains_core::bricks::{self, BRICKS};
use sqlx::{PgPool, Postgres, Transaction};

/// `(code, name, description, status, depends_on)`
const MODULES: &[(&str, &str, &str, &str, &[&str])] = &[
    (
        "registration",
        "Patient Registration",
        "Patient demographics, UHID generation, identity management",
        "enabled",
        &[],
    ),
    (
        "opd",
        "OPD / Outpatient",
        "OPD visits, token queue, consultations, follow-ups",
        "enabled",
        &["registration"],
    ),
    (
        "ipd",
        "IPD / Inpatient",
        "Admissions, bed management, discharge, nursing tasks",
        "enabled",
        &["registration"],
    ),
    (
        "lab",
        "Laboratory (LIS)",
        "Lab orders, sample collection, result entry, reporting",
        "enabled",
        &["registration"],
    ),
    (
        "pharmacy",
        "Pharmacy",
        "Prescriptions, dispensing, stock management",
        "enabled",
        &["registration"],
    ),
    (
        "billing",
        "Billing & Finance",
        "Invoices, payments, refunds, TPA/insurance billing",
        "enabled",
        &["registration"],
    ),
    (
        "radiology",
        "Radiology (RIS)",
        "Radiology orders, imaging, reporting (DICOM)",
        "available",
        &["registration"],
    ),
    (
        "blood_bank",
        "Blood Bank",
        "Blood inventory, cross-matching, transfusion tracking",
        "available",
        &["registration", "lab"],
    ),
    (
        "ot",
        "Operation Theatre",
        "OT scheduling, checklists, anaesthesia records",
        "available",
        &["registration", "ipd"],
    ),
    (
        "emergency",
        "Emergency / Casualty",
        "Triage, trauma care, emergency protocols",
        "available",
        &["registration"],
    ),
    (
        "nursing",
        "Nursing Station",
        "Nursing assessments, vitals, medication administration",
        "available",
        &["registration", "ipd"],
    ),
    (
        "diet",
        "Diet & Nutrition",
        "Patient diet plans, kitchen management, meal tracking",
        "available",
        &["registration", "ipd"],
    ),
    (
        "hr",
        "Human Resources",
        "Staff records, attendance, payroll, leave management",
        "available",
        &[],
    ),
    (
        "inventory",
        "Inventory & Stores",
        "Central stores, indent requisitions, stock management",
        "enabled",
        &[],
    ),
    (
        "reports",
        "Reports & Analytics",
        "MIS reports, dashboards, data exports, compliance reports",
        "available",
        &[],
    ),
    // Seeded DISABLED: the companion is a licensed add-on
    // (`ADD_ON_MODULES`), off until an operator enables it on the Modules
    // screen. The row is what that screen toggles — without it there is
    // nothing to switch on. Migration 0974 does the same for older tenants.
    (
        "companion",
        "Patient Companion",
        "Daily health companion in the patient app — medication adherence, observations and connected bands",
        "disabled",
        &["registration"],
    ),
    // A licensed add-on (#4901), seeded DISABLED for the same reason as the
    // companion; migration 1380 does the same for existing tenants. An
    // operator enables it in Admin -> Modules.
    (
        "flow",
        "MedBrains Flow",
        "Live crowd and wait view of the building, estimated from queues, check-ins, visitor passes and rosters",
        "disabled",
        &["opd"],
    ),
];

/// Seed module configuration for the DEFAULT tenant.
/// Idempotent — skips modules that already exist.
pub(super) async fn seed_module_config(
    pool: &PgPool,
    tenant_id: uuid::Uuid,
) -> Result<(), Box<dyn std::error::Error>> {
    let mut tx = pool.begin().await?;

    sqlx::query("SELECT set_config('app.tenant_id', $1::text, true)")
        .bind(tenant_id.to_string())
        .execute(&mut *tx)
        .await?;

    for &(code, name, description, status, depends_on) in MODULES {
        let deps: Vec<String> = depends_on.iter().map(|s| (*s).to_string()).collect();

        sqlx::query(
            "INSERT INTO module_config (tenant_id, code, name, description, status, depends_on) \
             VALUES ($1, $2, $3, $4, $5::module_status, $6) \
             ON CONFLICT (tenant_id, code) DO NOTHING",
        )
        .bind(tenant_id)
        .bind(code)
        .bind(name)
        .bind(description)
        .bind(status)
        .bind(&deps)
        .execute(&mut *tx)
        .await?;
    }

    tx.commit().await?;
    tracing::info!("Seeded {} modules", MODULES.len());
    Ok(())
}

/// The bricks a `MEDBRAINS_BRICKS` list picks, with every brick they need, or `None` when unset.
///
/// A comma-separated list of brick ids (`bricks::BRICKS`). One id that names no brick, or a list
/// that names none at all, refuses the whole list, so a typo never seeds a hospital missing a
/// module somebody asked for.
fn chosen_bricks(raw: Option<&str>) -> Result<Option<Vec<&'static str>>, String> {
    let Some(raw) = raw.filter(|r| !r.trim().is_empty()) else {
        return Ok(None);
    };
    let picked: Vec<&str> = raw
        .split(',')
        .map(str::trim)
        .filter(|id| !id.is_empty())
        .collect();
    let unknown: Vec<&str> = picked
        .iter()
        .copied()
        .filter(|id| bricks::find(id).is_none())
        .collect();
    if picked.is_empty() || !unknown.is_empty() {
        let known: Vec<&str> = BRICKS.iter().map(|b| b.id).collect();
        return Err(format!(
            "MEDBRAINS_BRICKS {raw:?} names no brick {:?}; known bricks: {}",
            unknown,
            known.join(",")
        ));
    }
    Ok(Some(bricks::with_dependencies(&picked)))
}

/// The brick choice made at install, written when the first hospital is created.
///
/// Every brick gets a row: `enabled` for the ones `MEDBRAINS_BRICKS` picks and those they need,
/// `disabled` for the rest, add-ons included. Unset, nothing is written and the defaults above
/// apply, as before. It runs in the transaction that creates the hospital, so a crash never leaves
/// one with every brick on, and never again after that: an existing hospital's modules are its
/// operator's, set on the Modules screen.
pub(super) async fn seed_chosen_bricks(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: uuid::Uuid,
) -> Result<(), Box<dyn std::error::Error>> {
    let Some(on) = chosen_bricks(std::env::var("MEDBRAINS_BRICKS").ok().as_deref())? else {
        return Ok(());
    };
    // One statement for every brick, not one per brick.
    let rows: Vec<serde_json::Value> = BRICKS
        .iter()
        .map(|brick| {
            serde_json::json!({
                "code": brick.id,
                "name": brick.name,
                "description": MODULES.iter().find(|m| m.0 == brick.id).map(|m| m.2),
                "status": if on.contains(&brick.id) { "enabled" } else { "disabled" },
                "depends_on": brick.depends_on,
            })
        })
        .collect();
    sqlx::query(
        "INSERT INTO module_config (tenant_id, code, name, description, status, depends_on) \
         SELECT $1, r.code, r.name, r.description, r.status::module_status, \
                ARRAY(SELECT jsonb_array_elements_text(r.depends_on)) \
         FROM jsonb_to_recordset($2) \
              AS r(code text, name text, description text, status text, depends_on jsonb) \
         ON CONFLICT (tenant_id, code) DO UPDATE SET status = EXCLUDED.status",
    )
    .bind(tenant_id)
    .bind(serde_json::Value::Array(rows))
    .execute(&mut **tx)
    .await?;
    tracing::info!(enabled = ?on, "Seeded the bricks chosen at install");
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::chosen_bricks;

    /// Unset keeps today's defaults; a pick brings what it needs, once, dependencies first.
    #[test]
    fn a_brick_choice_brings_its_dependencies() {
        assert_eq!(chosen_bricks(None), Ok(None));
        assert_eq!(chosen_bricks(Some("  ")), Ok(None));
        assert_eq!(
            chosen_bricks(Some("opd")),
            Ok(Some(vec!["registration", "opd"]))
        );
        assert_eq!(
            chosen_bricks(Some("registration, ot ,opd")),
            Ok(Some(vec!["registration", "ipd", "ot", "opd"]))
        );
    }

    /// One unknown id, or a list naming nothing, refuses the whole list and names the culprit.
    #[test]
    fn an_unknown_brick_refuses_the_list() {
        let err = chosen_bricks(Some("opd,pharmcy")).err().unwrap_or_default();
        assert!(err.contains("pharmcy"), "{err}");
        assert!(chosen_bricks(Some(",")).is_err());
    }
}
