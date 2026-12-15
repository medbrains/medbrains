//! Tenant mandatory MFA policy endpoints (`#6060`).
//!
//! Reads and updates `tenant_settings` (`security.mfa_required_roles`) alongside
//! per-role active user enrollment counts so hospital administrators can see how
//! many users in each role have not yet enrolled before enforcing two-factor
//! sign-in.

use std::collections::{BTreeMap, BTreeSet};

use axum::{Extension, Json, Router, extract::State, routing::get};
use medbrains_core::permissions;
use medbrains_kernel::{Actor, Claims, authz::permit, config as kcfg, tenant_tx};
use medbrains_server_core::{error::AppError, state::AppState};
use serde::{Deserialize, Serialize};
use sqlx::{Postgres, Transaction};
use uuid::Uuid;

const MAX_REQUIRED_ROLES: usize = 100;
const SECURITY_CATEGORY: &str = "security";
const MFA_REQUIRED_ROLES_KEY: &str = "mfa_required_roles";

/// Enrollment status counts for a single role in the tenant.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
struct RoleMfaEnrollmentStatus {
    /// Canonical role code stored in `users.role` and `security.mfa_required_roles`.
    role: String,
    /// Human-readable role label from `roles.name` (or formatted code fallback).
    display_name: String,
    /// Active users currently holding this role.
    total_users: i64,
    /// Active users in this role with TOTP MFA enabled.
    enrolled_users: i64,
    /// Active users in this role who have not yet enrolled in MFA.
    unenrolled_users: i64,
}

/// Response returned by `GET` and `PUT /api/auth/mfa/policy`.
#[derive(Debug, Clone, Serialize)]
struct MfaPolicyResponse {
    /// Role codes currently required to enrol in two-factor sign-in.
    required_roles: Vec<String>,
    /// Active roles in the tenant with enrolled and unenrolled user counts.
    roles: Vec<RoleMfaEnrollmentStatus>,
}

/// Request payload for `PUT /api/auth/mfa/policy`.
#[derive(Debug, Deserialize)]
struct UpdateMfaPolicyRequest {
    /// Complete set of role codes that must use two-factor sign-in.
    required_roles: Vec<String>,
    /// Optional audit reason for changing the policy.
    #[serde(default)]
    reason: Option<String>,
}

/// Validate, trim, and deduplicate role codes for `security.mfa_required_roles`.
fn normalize_required_roles(raw: &[String]) -> Result<Vec<String>, AppError> {
    if raw.len() > MAX_REQUIRED_ROLES {
        return Err(AppError::BadRequest(format!(
            "At most {MAX_REQUIRED_ROLES} roles may be specified"
        )));
    }
    let mut seen = BTreeSet::new();
    let mut out = Vec::with_capacity(raw.len());
    for entry in raw {
        let code = entry.trim();
        if code.is_empty() {
            return Err(AppError::BadRequest("Role code cannot be blank".to_owned()));
        }
        if seen.insert(code.to_owned()) {
            out.push(code.to_owned());
        }
    }
    Ok(out)
}

/// Convert a `snake_case` role code into a readable label when no custom role name exists.
fn fallback_role_label(code: &str) -> String {
    code.split('_')
        .filter(|part| !part.is_empty())
        .map(|part| {
            let mut chars = part.chars();
            chars.next().map_or_else(String::new, |first| {
                format!("{}{}", first.to_uppercase(), chars.as_str())
            })
        })
        .collect::<Vec<_>>()
        .join(" ")
}

/// Build an empty enrollment row for `code`, preferring `name` when non-empty.
fn empty_role_row(code: &str, name: Option<&str>) -> RoleMfaEnrollmentStatus {
    let display_name = name
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map_or_else(|| fallback_role_label(code), ToOwned::to_owned);
    RoleMfaEnrollmentStatus {
        role: code.to_owned(),
        display_name,
        total_users: 0,
        enrolled_users: 0,
        unenrolled_users: 0,
    }
}

/// Combine tenant role metadata, per-role user counts, and currently required roles.
fn merge_role_enrollment_rows(
    role_names: Vec<(String, String)>,
    user_counts: Vec<(String, i64, i64)>,
    required_roles: &[String],
) -> Vec<RoleMfaEnrollmentStatus> {
    let mut by_code: BTreeMap<String, RoleMfaEnrollmentStatus> = BTreeMap::new();
    for (code, name) in role_names {
        by_code.insert(code.clone(), empty_role_row(&code, Some(&name)));
    }
    for (role, total, enrolled) in user_counts {
        let entry = by_code
            .entry(role.clone())
            .or_insert_with(|| empty_role_row(&role, None));
        entry.total_users = total;
        entry.enrolled_users = enrolled;
        entry.unenrolled_users = total.saturating_sub(enrolled);
    }
    for code in required_roles {
        by_code
            .entry(code.clone())
            .or_insert_with(|| empty_role_row(code, None));
    }
    by_code.into_values().collect()
}

/// Load the tenant's MFA role policy and per-role user counts inside an RLS-scoped tx.
async fn load_mfa_policy(
    tx: &mut Transaction<'_, Postgres>,
    tenant_id: Uuid,
) -> Result<MfaPolicyResponse, AppError> {
    let raw_required: Option<serde_json::Value> = sqlx::query_scalar(
        "SELECT value FROM tenant_settings \
         WHERE tenant_id = $1 AND category = $2 AND key = $3 AND deleted_at IS NULL",
    )
    .bind(tenant_id)
    .bind(SECURITY_CATEGORY)
    .bind(MFA_REQUIRED_ROLES_KEY)
    .fetch_optional(&mut **tx)
    .await?;
    let required_roles: Vec<String> = raw_required
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();

    let role_names: Vec<(String, String)> = sqlx::query_as(
        "SELECT code, name FROM roles \
         WHERE tenant_id = $1 AND is_active = true AND deleted_at IS NULL \
         ORDER BY name, code LIMIT 500",
    )
    .bind(tenant_id)
    .fetch_all(&mut **tx)
    .await?;

    let user_counts: Vec<(String, i64, i64)> = sqlx::query_as(
        "SELECT role::text, \
                COUNT(*)::bigint AS total_users, \
                COUNT(*) FILTER (WHERE mfa_enabled)::bigint AS enrolled_users \
         FROM users \
         WHERE tenant_id = $1 AND is_active = true AND deleted_at IS NULL \
         GROUP BY role \
         ORDER BY role LIMIT 500",
    )
    .bind(tenant_id)
    .fetch_all(&mut **tx)
    .await?;

    let roles = merge_role_enrollment_rows(role_names, user_counts, &required_roles);
    Ok(MfaPolicyResponse {
        required_roles,
        roles,
    })
}

/// `GET /api/auth/mfa/policy` — read mandatory MFA roles and per-role enrollment counts.
async fn get_mfa_policy(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
) -> Result<Json<MfaPolicyResponse>, AppError> {
    let p = permit(&claims, permissions::admin::settings::general::MANAGE)?;
    let mut tx = tenant_tx(&state.db, &p).await?;
    let response = load_mfa_policy(&mut tx, claims.tenant_id).await?;
    tx.commit().await?;
    Ok(Json(response))
}

/// `PUT /api/auth/mfa/policy` — persist `security.mfa_required_roles` with audit trail.
async fn update_mfa_policy(
    State(state): State<AppState>,
    Extension(claims): Extension<Claims>,
    Json(body): Json<UpdateMfaPolicyRequest>,
) -> Result<Json<MfaPolicyResponse>, AppError> {
    let p = permit(&claims, permissions::admin::settings::general::MANAGE)?;
    let normalized = normalize_required_roles(&body.required_roles)?;
    let mut tx = tenant_tx(&state.db, &p).await?;
    let value = serde_json::json!(normalized);
    kcfg::upsert_setting_audited(
        &mut tx,
        Actor::from_claims(&claims),
        (SECURITY_CATEGORY, MFA_REQUIRED_ROLES_KEY),
        &value,
        body.reason.as_deref(),
    )
    .await?;
    let response = load_mfa_policy(&mut tx, claims.tenant_id).await?;
    tx.commit().await?;
    Ok(Json(response))
}

/// MFA policy administration routes.
pub(crate) fn router() -> Router<AppState> {
    Router::new().route(
        "/api/auth/mfa/policy",
        get(get_mfa_policy).put(update_mfa_policy),
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Trims whitespace, removes duplicates, and rejects blank or oversized role lists.
    #[test]
    fn normalize_required_roles_validates_and_deduplicates() {
        let ok = normalize_required_roles(&[
            " hospital_admin ".to_owned(),
            "doctor".to_owned(),
            "hospital_admin".to_owned(),
        ]);
        assert!(matches!(ok, Ok(ref v) if v == &["hospital_admin", "doctor"]));

        assert!(normalize_required_roles(&["   ".to_owned()]).is_err());

        let too_many: Vec<String> = (0..=MAX_REQUIRED_ROLES).map(|i| format!("r{i}")).collect();
        assert!(normalize_required_roles(&too_many).is_err());
    }

    /// Merges role metadata, user counts, and required roles with accurate unenrolled totals.
    #[test]
    fn merge_role_enrollment_rows_computes_unenrolled_counts() {
        let rows = merge_role_enrollment_rows(
            vec![
                ("hospital_admin".to_owned(), "Hospital Admin".to_owned()),
                ("pharmacist".to_owned(), String::new()),
            ],
            vec![
                ("hospital_admin".to_owned(), 5, 2),
                ("doctor".to_owned(), 10, 10),
            ],
            &["billing_manager".to_owned()],
        );
        assert_eq!(rows.len(), 4);
        assert_eq!(rows[0].role, "billing_manager");
        assert_eq!(rows[0].display_name, "Billing Manager");
        assert_eq!(rows[0].unenrolled_users, 0);
        assert_eq!(rows[1].role, "doctor");
        assert_eq!(rows[1].enrolled_users, 10);
        assert_eq!(rows[1].unenrolled_users, 0);
        assert_eq!(rows[2].role, "hospital_admin");
        assert_eq!(rows[2].display_name, "Hospital Admin");
        assert_eq!(rows[2].unenrolled_users, 3);
        assert_eq!(rows[3].role, "pharmacist");
        assert_eq!(rows[3].display_name, "Pharmacist");
    }
}
