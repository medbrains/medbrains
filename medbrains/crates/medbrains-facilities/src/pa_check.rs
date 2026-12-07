//! Prior-authorisation requirement evaluation across all active in-date
//! patient insurance policies (MB-210).

use axum::{Extension, Json, extract::State};
use medbrains_core::insurance::PaCheckResult;
use medbrains_core::permissions;
use medbrains_server_core::{
    error::AppError, middleware::auth::Claims, middleware::authorization::require_permission,
    state::AppState,
};
use rust_decimal::Decimal;
use uuid::Uuid;

use crate::insurance::CheckPaRequest;

#[derive(Debug, sqlx::FromRow)]
struct ActivePolicyRow {
    insurance_provider: Option<String>,
    tpa_name: Option<String>,
    coverage_type: Option<String>,
}

#[derive(Debug, sqlx::FromRow)]
struct PaRuleRow {
    id: Uuid,
    rule_name: String,
    insurance_provider: Option<String>,
    scheme_type: Option<String>,
    tpa_name: Option<String>,
    service_type: Option<String>,
    charge_code: Option<String>,
    charge_code_pattern: Option<String>,
    cost_threshold: Option<Decimal>,
    los_threshold: Option<i32>,
}

/// Match a charge code against a simple wildcard pattern (`*` or `%` matches
/// zero or more characters; ASCII case-insensitive). Bounded linear-time
/// matcher with no regex backtracking risk.
fn matches_charge_code_pattern(pattern: &str, code: &str) -> bool {
    let pat: Vec<u8> = pattern.trim().to_ascii_lowercase().into_bytes();
    let txt: Vec<u8> = code.trim().to_ascii_lowercase().into_bytes();
    if pat.is_empty() {
        return true;
    }
    let (mut pi, mut ti) = (0usize, 0usize);
    let (mut star_pi, mut star_ti) = (None, 0usize);
    while ti < txt.len() {
        if pi < pat.len() && (pat[pi] == b'*' || pat[pi] == b'%') {
            star_pi = Some(pi);
            pi += 1;
            star_ti = ti;
        } else if pi < pat.len() && pat[pi] == txt[ti] {
            pi += 1;
            ti += 1;
        } else if let Some(sp) = star_pi {
            pi = sp + 1;
            star_ti += 1;
            ti = star_ti;
        } else {
            return false;
        }
    }
    while pi < pat.len() && (pat[pi] == b'*' || pat[pi] == b'%') {
        pi += 1;
    }
    pi == pat.len()
}

/// Check whether a rule matches a given policy and procedure request.
fn rule_matches(rule: &PaRuleRow, policy: &ActivePolicyRow, req: &CheckPaRequest) -> bool {
    if let Some(ref p) = rule.insurance_provider
        && policy
            .insurance_provider
            .as_deref()
            .is_none_or(|v| !v.eq_ignore_ascii_case(p))
    {
        return false;
    }
    if let Some(ref t) = rule.tpa_name
        && policy
            .tpa_name
            .as_deref()
            .is_none_or(|v| !v.eq_ignore_ascii_case(t))
    {
        return false;
    }
    if let Some(ref scheme) = rule.scheme_type
        && policy
            .coverage_type
            .as_deref()
            .is_none_or(|v| !v.eq_ignore_ascii_case(scheme))
    {
        return false;
    }
    if let Some(ref st) = rule.service_type
        && !st.eq_ignore_ascii_case(&req.service_type)
    {
        return false;
    }
    if let Some(ref cc) = rule.charge_code
        && req
            .charge_code
            .as_deref()
            .is_none_or(|v| !v.eq_ignore_ascii_case(cc))
    {
        return false;
    }
    if let Some(ref pat) = rule.charge_code_pattern
        && req
            .charge_code
            .as_deref()
            .is_none_or(|v| !matches_charge_code_pattern(pat, v))
    {
        return false;
    }
    if let Some(cost_min) = rule.cost_threshold
        && req.estimated_cost.is_none_or(|c| c < cost_min)
    {
        return false;
    }
    if let Some(los_min) = rule.los_threshold
        && req.expected_los.is_none_or(|l| l < los_min)
    {
        return false;
    }
    true
}

/// Check whether prior authorisation is required for a patient's active in-date
/// insurance policies and requested service/procedure.
pub async fn check_pa_required(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<CheckPaRequest>,
) -> Result<Json<PaCheckResult>, AppError> {
    require_permission(&claims, permissions::insurance::prior_auth::LIST)?;
    medbrains_authz_gate::require_patient_billing_access(&state, &claims, body.patient_id).await?;

    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &claims.tenant_id).await?;

    // Check every active, non-deleted, in-date insurance policy (not only priority=1).
    let policies: Vec<ActivePolicyRow> = sqlx::query_as(
        "SELECT insurance_provider, tpa_name, coverage_type \
         FROM patient_insurance \
         WHERE tenant_id = $1 AND patient_id = $2 \
           AND is_active = true AND deleted_at IS NULL \
           AND valid_from <= CURRENT_DATE AND valid_until >= CURRENT_DATE \
         ORDER BY priority ASC",
    )
    .bind(claims.tenant_id)
    .bind(body.patient_id)
    .fetch_all(&mut *tx)
    .await?;

    if policies.is_empty() {
        tx.commit().await?;
        return Ok(Json(PaCheckResult {
            required: false,
            matching_rule_id: None,
            rule_name: None,
        }));
    }

    let rules: Vec<PaRuleRow> = sqlx::query_as(
        "SELECT id, rule_name, insurance_provider, scheme_type::text AS scheme_type, \
                tpa_name, service_type, charge_code, charge_code_pattern, \
                cost_threshold, los_threshold \
         FROM pa_requirement_rules \
         WHERE tenant_id = $1 AND is_active = true AND deleted_at IS NULL \
         ORDER BY priority DESC",
    )
    .bind(claims.tenant_id)
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;

    let matched = rules
        .iter()
        .find(|rule| policies.iter().any(|p| rule_matches(rule, p, &body)));

    Ok(Json(match matched {
        Some(r) => PaCheckResult {
            required: true,
            matching_rule_id: Some(r.id),
            rule_name: Some(r.rule_name.clone()),
        },
        None => PaCheckResult {
            required: false,
            matching_rule_id: None,
            rule_name: None,
        },
    }))
}

#[cfg(test)]
mod tests {
    use super::{ActivePolicyRow, PaRuleRow, matches_charge_code_pattern, rule_matches};
    use crate::insurance::CheckPaRequest;
    use rust_decimal::Decimal;
    use uuid::Uuid;

    #[test]
    fn wildcard_charge_code_patterns_match_case_insensitively() {
        assert!(matches_charge_code_pattern("SURG-*", "surg-1042"));
        assert!(matches_charge_code_pattern("PMJAY-%", "PMJAY-CARD-01"));
        assert!(matches_charge_code_pattern("RAD-MRI", "rad-mri"));
        assert!(!matches_charge_code_pattern("SURG-*", "LAB-1042"));
        assert!(!matches_charge_code_pattern("*-CT", "RAD-MRI"));
    }

    #[test]
    fn rule_matches_scheme_type_and_pattern_across_secondary_policy() {
        let secondary = ActivePolicyRow {
            insurance_provider: Some("PMJAY".to_owned()),
            tpa_name: None,
            coverage_type: Some("government".to_owned()),
        };
        let rule = PaRuleRow {
            id: Uuid::nil(),
            rule_name: "PMJAY Cardiac Surgery".to_owned(),
            insurance_provider: None,
            scheme_type: Some("government".to_owned()),
            tpa_name: None,
            service_type: Some("surgery".to_owned()),
            charge_code: None,
            charge_code_pattern: Some("CARD-*".to_owned()),
            cost_threshold: Some(Decimal::from(50_000)),
            los_threshold: None,
        };
        let req = CheckPaRequest {
            patient_id: Uuid::nil(),
            service_type: "surgery".to_owned(),
            charge_code: Some("CARD-CABG".to_owned()),
            estimated_cost: Some(Decimal::from(120_000)),
            expected_los: Some(5),
        };
        assert!(rule_matches(&rule, &secondary, &req));

        let non_matching_req = CheckPaRequest {
            estimated_cost: Some(Decimal::from(10_000)),
            ..req
        };
        assert!(!rule_matches(&rule, &secondary, &non_matching_req));
    }
}
