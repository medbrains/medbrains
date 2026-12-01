//! OPD's prescribing policy asks the pharmacy catalogue which lines are `AWaRe`
//! Reserve or non-formulary. The answer is the pharmacy brick's, so it is
//! wired here, where both bricks are linked, and OPD builds without pharmacy
//! (docs/decisions/2026-11-30-opd-without-pharmacy.md).

use std::future::Future;
use std::pin::Pin;

use medbrains_opd::PrescriptionItemInput;
use medbrains_opd::rx_policy::{PolicyFinding, PolicyRule};
use medbrains_pharmacy::MedicationSafetyWarning;
use medbrains_pharmacy::rx_safety::{self, RxLine};
use medbrains_server_core::error::AppError;
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

/// The pharmacy's Reserve and non-formulary findings for an OPD prescription,
/// in the shape OPD's policy reads.
pub(super) fn lookup<'a, 't>(
    tx: &'a mut Transaction<'t, Postgres>,
    tenant_id: Uuid,
    patient_id: Uuid,
    items: &'a [PrescriptionItemInput],
) -> Pin<Box<dyn Future<Output = Result<Vec<PolicyFinding>, AppError>> + Send + 'a>> {
    Box::pin(async move {
        let lines: Vec<RxLine> = items
            .iter()
            .map(|i| RxLine {
                drug_name: i.drug_name.clone(),
                catalog_item_id: i.catalog_item_id,
            })
            .collect();
        let findings = rx_safety::policy_findings_in_tx(tx, tenant_id, patient_id, &lines).await?;
        Ok(findings.into_iter().filter_map(to_policy).collect())
    })
}

/// A pharmacy finding as an OPD policy finding; LASA cautions are the
/// pharmacist's, not the prescriber's, and are dropped.
fn to_policy(finding: MedicationSafetyWarning) -> Option<PolicyFinding> {
    let rule = match finding.code.as_str() {
        rx_safety::RESERVE_ANTIBIOTIC => PolicyRule::ReserveAntibiotic,
        rx_safety::NON_FORMULARY => PolicyRule::NonFormulary,
        _ => return None,
    };
    let text = |key: &str| finding.detail.get(key).filter(|v| !v.is_null());
    Some(PolicyFinding {
        rule,
        ingredient: text("ingredient")
            .and_then(|v| v.as_str())
            .map(str::to_owned),
        has_live_request: text("request_status").is_some(),
        drug_name: finding.drug_name,
    })
}

#[cfg(test)]
mod tests {
    use super::to_policy;
    use medbrains_opd::rx_policy::PolicyRule;
    use medbrains_pharmacy::rx_safety::{NON_FORMULARY, RESERVE_ANTIBIOTIC};
    use medbrains_pharmacy::{MedicationSafetySeverity, MedicationSafetyWarning};
    use serde_json::json;

    fn finding(code: &str, detail: serde_json::Value) -> MedicationSafetyWarning {
        MedicationSafetyWarning {
            code: code.to_owned(),
            severity: MedicationSafetySeverity::Block,
            message: String::new(),
            catalog_item_id: None,
            drug_name: "Meronem".to_owned(),
            detail,
        }
    }

    #[test]
    fn maps_reserve_and_formulary_and_drops_the_rest() {
        let unrequested = to_policy(finding(
            RESERVE_ANTIBIOTIC,
            json!({ "request_status": null, "ingredient": "meropenem" }),
        ))
        .map(|f| (f.rule, f.has_live_request, f.ingredient));
        assert_eq!(
            unrequested,
            Some((
                PolicyRule::ReserveAntibiotic,
                false,
                Some("meropenem".to_owned())
            ))
        );
        let pending = to_policy(finding(
            RESERVE_ANTIBIOTIC,
            json!({ "request_status": "pending" }),
        ));
        assert!(pending.is_some_and(|f| f.has_live_request));
        let off_formulary = to_policy(finding(NON_FORMULARY, json!({})));
        assert_eq!(
            off_formulary.map(|f| f.rule),
            Some(PolicyRule::NonFormulary)
        );
        assert!(to_policy(finding("LASA_LOOK_ALIKE", json!({}))).is_none());
    }
}
