//! Drug–drug interactions among a set of medicines, from the hospital's
//! `drug_interactions` rules (edited through `medbrains-knowledge` change
//! sets).
//!
//! One reader for every gate that asks: prescribing (OPD, the CDS check in
//! telehealth) and the pharmacist's dispense gate (`rx_safety`). It lives
//! here so the pharmacy brick checks interactions without building OPD's
//! (docs/decisions/2026-11-30-pharmacy-cluster-interactions.md).

use sqlx::PgConnection;
use uuid::Uuid;

/// One active rule whose two medicines are both in the set asked about.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct InteractionAlert {
    pub drug_a: String,
    pub drug_b: String,
    pub severity: String,
    pub description: String,
    pub management: Option<String>,
}

/// Active interaction alerts among `drug_names`: a rule counts only when
/// both its medicines are present, matched case-insensitively. Fewer than
/// two names cannot interact, and no query is made.
///
/// # Errors
/// A database fault.
pub async fn alerts_for_drugs(
    conn: &mut PgConnection,
    tenant_id: Uuid,
    drug_names: &[String],
) -> Result<Vec<InteractionAlert>, sqlx::Error> {
    let lowered: Vec<String> = drug_names.iter().map(|n| n.to_lowercase()).collect();
    if lowered.len() < 2 {
        return Ok(Vec::new());
    }
    let rows: Vec<InteractionAlert> =
        sqlx::query_as::<_, (String, String, String, String, Option<String>)>(
            "SELECT drug_a_name, drug_b_name, severity, description, management \
           FROM drug_interactions \
          WHERE tenant_id = $1 AND is_active = true AND deleted_at IS NULL \
            AND (lower(drug_a_name) = ANY($2) OR lower(drug_b_name) = ANY($2))",
        )
        .bind(tenant_id)
        .bind(&lowered)
        .fetch_all(conn)
        .await?
        .into_iter()
        .map(
            |(drug_a, drug_b, severity, description, management)| InteractionAlert {
                drug_a,
                drug_b,
                severity,
                description,
                management,
            },
        )
        .collect();
    Ok(both_present(rows, &lowered))
}

/// The rules whose two medicines are both in `lowered`; the query matches
/// either one, so a rule naming one medicine outside the set is dropped here.
fn both_present(rows: Vec<InteractionAlert>, lowered: &[String]) -> Vec<InteractionAlert> {
    rows.into_iter()
        .filter(|r| {
            lowered.contains(&r.drug_a.to_lowercase()) && lowered.contains(&r.drug_b.to_lowercase())
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::{InteractionAlert, both_present};

    fn rule(a: &str, b: &str) -> InteractionAlert {
        InteractionAlert {
            drug_a: a.to_owned(),
            drug_b: b.to_owned(),
            severity: "major".to_owned(),
            description: String::new(),
            management: None,
        }
    }

    #[test]
    fn a_rule_counts_only_when_both_medicines_are_present_in_any_case() {
        let asked = ["warfarin".to_owned(), "aspirin".to_owned()];
        let kept = both_present(
            vec![rule("Warfarin", "Aspirin"), rule("Warfarin", "Ibuprofen")],
            &asked,
        );
        assert_eq!(kept, vec![rule("Warfarin", "Aspirin")]);
    }
}
