//! Prior-authorisation requirement evaluation across all active in-date
//! patient insurance policies (MB-210).

use axum::{Extension, Json, extract::State};
use medbrains_core::insurance::PaCheckResult;
use medbrains_core::permissions;
use medbrains_server_core::{error::AppError, middleware::auth::Claims, state::AppState};
use rust_decimal::Decimal;
use uuid::Uuid;

use crate::insurance::{CheckPaRequest, require_patient_billing_access, require_permission};

#[derive(Debug, Default, sqlx::FromRow)]
struct ActivePolicyRow {
    insurance_provider: Option<String>,
    plan_name: Option<String>,
    tpa_name: Option<String>,
    coverage_type: Option<String>,
}

/// Derive canonical `insurance_scheme_type` from a `patient_insurance` row.
fn derive_scheme_type(policy: &ActivePolicyRow) -> &'static str {
    // Whole-token matching for short acronyms that collide inside ordinary words
    // ("Genesis" -> "esis", "Techs" -> "echs"); separator-stripped substring matching
    // for distinctive scheme names so spaced, hyphenated, and concatenated spellings match.
    const SCHEMES: &[(&[&str], &[&str], &str)] = &[
        (&[], &["pmjay", "ayushman"], "pmjay"),
        (&["cghs"], &[], "cghs"),
        (&["echs"], &[], "echs"),
        (&["esis", "esic"], &[], "esis"),
        (
            &[],
            &[
                "statescheme",
                "aarogyasri",
                "cmchis",
                "karunya",
                "swasthyasathi",
            ],
            "state_scheme",
        ),
    ];
    let haystack = [
        policy.coverage_type.as_deref().unwrap_or_default(),
        policy.insurance_provider.as_deref().unwrap_or_default(),
        policy.plan_name.as_deref().unwrap_or_default(),
        policy.tpa_name.as_deref().unwrap_or_default(),
    ]
    .join(" ")
    .to_ascii_lowercase();
    let tokens: Vec<&str> = haystack
        .split(|c: char| !c.is_ascii_alphanumeric())
        .filter(|t| !t.is_empty())
        .collect();
    let compact: String = haystack
        .chars()
        .filter(char::is_ascii_alphanumeric)
        .collect();
    SCHEMES
        .iter()
        .find(|(exact, substr, _)| {
            exact.iter().any(|n| tokens.contains(n)) || substr.iter().any(|n| compact.contains(n))
        })
        .map_or("private", |(_, _, scheme)| *scheme)
}

#[derive(Debug, Default, sqlx::FromRow)]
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

/// Case-insensitive optional field matcher (`None` constraint always matches).
fn eq_ci(expected: Option<&str>, actual: Option<&str>) -> bool {
    expected.is_none_or(|e| actual.is_some_and(|a| a.eq_ignore_ascii_case(e)))
}

/// Check whether a policy matches the insurer, TPA, and scheme constraints on a PA rule.
fn policy_matches_rule(rule: &PaRuleRow, policy: &ActivePolicyRow) -> bool {
    eq_ci(
        rule.insurance_provider.as_deref(),
        policy.insurance_provider.as_deref(),
    ) && eq_ci(rule.tpa_name.as_deref(), policy.tpa_name.as_deref())
        && rule.scheme_type.as_deref().is_none_or(|scheme| {
            policy
                .coverage_type
                .as_deref()
                .is_some_and(|v| v.eq_ignore_ascii_case(scheme))
                || derive_scheme_type(policy).eq_ignore_ascii_case(scheme)
        })
}

/// Check whether a procedure request matches service, charge-code, cost, and LOS constraints.
fn request_matches_rule(rule: &PaRuleRow, req: &CheckPaRequest) -> bool {
    let pattern_ok = rule
        .charge_code_pattern
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .is_none_or(|pat| {
            req.charge_code
                .as_deref()
                .is_some_and(|v| matches_charge_code_pattern(pat, v))
        });
    eq_ci(rule.service_type.as_deref(), Some(&req.service_type))
        && eq_ci(rule.charge_code.as_deref(), req.charge_code.as_deref())
        && pattern_ok
        && rule
            .cost_threshold
            .is_none_or(|min| req.estimated_cost.is_some_and(|c| c >= min))
        && rule
            .los_threshold
            .is_none_or(|min| req.expected_los.is_some_and(|l| l >= min))
}

/// Check whether a rule matches a given policy and procedure request.
fn rule_matches(rule: &PaRuleRow, policy: &ActivePolicyRow, req: &CheckPaRequest) -> bool {
    policy_matches_rule(rule, policy) && request_matches_rule(rule, req)
}

/// Fetch all active in-date patient policies and active PA rules in one transaction.
async fn fetch_policies_and_rules(
    state: &AppState,
    tenant_id: Uuid,
    patient_id: Uuid,
) -> Result<(Vec<ActivePolicyRow>, Vec<PaRuleRow>), AppError> {
    let mut tx = state.db.begin().await?;
    medbrains_db::pool::set_tenant_context(&mut tx, &tenant_id).await?;

    let policies: Vec<ActivePolicyRow> = sqlx::query_as(
        "SELECT insurance_provider, plan_name, tpa_name, coverage_type \
         FROM patient_insurance \
         WHERE tenant_id = $1 AND patient_id = $2 \
           AND is_active = true AND deleted_at IS NULL \
           AND valid_from <= CURRENT_DATE AND valid_until >= CURRENT_DATE \
         ORDER BY priority ASC",
    )
    .bind(tenant_id)
    .bind(patient_id)
    .fetch_all(&mut *tx)
    .await?;

    if policies.is_empty() {
        tx.commit().await?;
        return Ok((policies, Vec::new()));
    }

    let rules: Vec<PaRuleRow> = sqlx::query_as(
        "SELECT id, rule_name, insurance_provider, scheme_type::text AS scheme_type, \
                tpa_name, service_type, charge_code, charge_code_pattern, \
                cost_threshold, los_threshold \
         FROM pa_requirement_rules \
         WHERE tenant_id = $1 AND is_active = true AND deleted_at IS NULL \
         ORDER BY priority DESC",
    )
    .bind(tenant_id)
    .fetch_all(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok((policies, rules))
}

/// Check whether prior authorisation is required for a patient's active in-date
/// insurance policies and requested service/procedure.
pub async fn check_pa_required(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<CheckPaRequest>,
) -> Result<Json<PaCheckResult>, AppError> {
    require_permission(&claims, permissions::insurance::prior_auth::LIST)?;
    require_patient_billing_access(&state, &claims, body.patient_id).await?;

    let (policies, rules) =
        fetch_policies_and_rules(&state, claims.tenant_id, body.patient_id).await?;
    let matched = rules
        .iter()
        .find(|rule| policies.iter().any(|p| rule_matches(rule, p, &body)));

    Ok(Json(matched.map_or(
        PaCheckResult {
            required: false,
            matching_rule_id: None,
            rule_name: None,
        },
        |r| PaCheckResult {
            required: true,
            matching_rule_id: Some(r.id),
            rule_name: Some(r.rule_name.clone()),
        },
    )))
}

#[cfg(test)]
#[allow(clippy::unwrap_used, clippy::expect_used)]
mod tests {
    use super::{
        ActivePolicyRow, PaRuleRow, derive_scheme_type, matches_charge_code_pattern, rule_matches,
    };
    use crate::insurance::CheckPaRequest;
    use rust_decimal::Decimal;
    use uuid::Uuid;

    #[test]
    fn wildcard_patterns_and_scheme_derivation() {
        assert!(matches_charge_code_pattern("SURG-*", "surg-1042"));
        assert!(matches_charge_code_pattern("PMJAY-%", "PMJAY-CARD-01"));
        assert!(matches_charge_code_pattern("RAD-MRI", "rad-mri"));
        assert!(!matches_charge_code_pattern("SURG-*", "LAB-1042"));
        assert!(!matches_charge_code_pattern("*-CT", "RAD-MRI"));

        let pmjay = ActivePolicyRow {
            insurance_provider: Some("National Health Authority".into()),
            plan_name: Some("Ayushman Bharat PM-JAY".into()),
            coverage_type: Some("cashless".into()),
            ..Default::default()
        };
        assert_eq!(derive_scheme_type(&pmjay), "pmjay");

        let private_policy = ActivePolicyRow {
            insurance_provider: Some("Star Health".into()),
            coverage_type: Some("cashless".into()),
            ..Default::default()
        };
        assert_eq!(derive_scheme_type(&private_policy), "private");
        // Regression (#6629): short acronyms need whole tokens; distinctive names ignore separators.
        for (provider, expected) in [
            ("Genesis Health Insurance", "private"),
            ("Techs Care TPA", "private"),
            ("Swasthya Plus Shield", "private"),
            ("ESIC Regional", "esis"),
            ("CGHS Delhi", "cghs"),
            ("ECHS Polyclinic", "echs"),
            ("PM JAY Benefit", "pmjay"),
            ("AyushmanBharatTrust", "pmjay"),
            ("PMJAYPlus", "pmjay"),
            ("State-Scheme Health", "state_scheme"),
            ("Swasthya-Sathi West Bengal", "state_scheme"),
            ("SwasthyaSathiTrust", "state_scheme"),
        ] {
            let p = ActivePolicyRow {
                insurance_provider: Some(provider.into()),
                ..Default::default()
            };
            assert_eq!(derive_scheme_type(&p), expected, "{provider}");
        }
    }

    #[test]
    fn rule_matching_across_secondary_policy_and_blank_pattern() {
        let secondary = ActivePolicyRow {
            insurance_provider: Some("PMJAY".into()),
            coverage_type: Some("cashless".into()),
            ..Default::default()
        };
        let rule = PaRuleRow {
            rule_name: "PMJAY Cardiac Surgery".into(),
            scheme_type: Some("pmjay".into()),
            service_type: Some("surgery".into()),
            charge_code_pattern: Some("CARD-*".into()),
            cost_threshold: Some(Decimal::from(50_000)),
            ..Default::default()
        };
        let req = CheckPaRequest {
            patient_id: Uuid::nil(),
            service_type: "surgery".into(),
            charge_code: Some("CARD-CABG".into()),
            estimated_cost: Some(Decimal::from(120_000)),
            expected_los: Some(5),
        };
        assert!(rule_matches(&rule, &secondary, &req));
        assert!(!rule_matches(
            &rule,
            &secondary,
            &CheckPaRequest {
                estimated_cost: Some(Decimal::from(10_000)),
                ..req
            }
        ));

        let blank_rule = PaRuleRow {
            scheme_type: Some("pmjay".into()),
            service_type: Some("surgery".into()),
            charge_code_pattern: Some("   ".into()),
            ..Default::default()
        };
        assert!(rule_matches(
            &blank_rule,
            &secondary,
            &CheckPaRequest {
                patient_id: Uuid::nil(),
                service_type: "surgery".into(),
                charge_code: None,
                estimated_cost: None,
                expected_los: None,
            }
        ));
    }
}
