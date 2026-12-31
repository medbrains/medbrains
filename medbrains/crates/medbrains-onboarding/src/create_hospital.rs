//! Operator-driven hospital (tenant) creation on a running install (#6059).

use argon2::{Argon2, PasswordHasher};
use medbrains_kernel::{
    Permit,
    audit::{AuditEntry, append as audit_append},
    tenant_tx,
};
use medbrains_server_core::{
    error::AppError,
    validation::{self, PasswordCheck, ValidationErrors, validate_password},
};
use serde_json::json;
use sqlx::PgPool;
use uuid::Uuid;

use crate::clinic_defaults;

/// Details required to provision a new hospital and its first administrator.
#[derive(Debug, Clone)]
pub struct NewHospital {
    pub code: String,
    pub name: String,
    pub hospital_type: String,
    pub admin_username: String,
    pub admin_email: String,
    pub admin_full_name: String,
    pub admin_password: String,
    pub country_code: Option<String>,
    pub specialty_system: Option<String>,
}

/// Identifiers returned after a new hospital is committed.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct CreatedHospital {
    pub tenant_id: Uuid,
    pub user_id: Uuid,
    pub code: String,
}

impl<'a> From<&'a NewHospital> for PasswordCheck<'a> {
    /// Checks the administrator password against username, hospital name, and hospital code.
    fn from(input: &'a NewHospital) -> Self {
        Self {
            password: &input.admin_password,
            username: &input.admin_username,
            hospital_name: &input.name,
            hospital_code: &input.code,
        }
    }
}

/// Validates every hospital and initial-administrator field before any database write.
///
/// # Errors
/// Returns `AppError::ValidationFailed` when any required field or password rule fails.
pub fn validate_new_hospital(input: &NewHospital) -> Result<(), AppError> {
    let mut errors = ValidationErrors::new();
    validation::validate_name(&mut errors, "hospital_name", &input.name);
    validation::validate_code(&mut errors, "hospital_code", &input.code);
    if input.hospital_type.trim().is_empty() {
        errors.add("hospital_type", "Hospital type is required");
    }
    validation::validate_name(&mut errors, "admin_full_name", &input.admin_full_name);
    validation::validate_username(&mut errors, "admin_username", &input.admin_username);
    validation::validate_email(&mut errors, "admin_email", &input.admin_email);
    validate_password(&mut errors, "admin_password", input);
    if errors.has_errors() {
        return Err(AppError::ValidationFailed(errors));
    }
    Ok(())
}

/// Creates a hospital and its first `hospital_admin` inside one atomic transaction.
///
/// The administrator is always created with `must_change_password = true` and
/// placed into onboarding step 2 (`onboarding_progress`). No trial row is added
/// and `TRIAL_SIGNUP` is not consulted.
///
/// # Errors
/// Returns validation errors, `AppError::Conflict` on a duplicate hospital code,
/// or database/hashing errors (rolling back all writes).
pub async fn create_hospital(
    db: &PgPool,
    input: &NewHospital,
) -> Result<CreatedHospital, AppError> {
    validate_new_hospital(input)?;
    let code_taken: bool =
        sqlx::query_scalar("SELECT EXISTS(SELECT 1 FROM tenants WHERE code = $1)")
            .bind(&input.code)
            .fetch_one(db)
            .await?;
    if code_taken {
        return Err(AppError::Conflict(format!(
            "A hospital with code '{}' already exists",
            input.code
        )));
    }
    let password_hash = hash_password(&input.admin_password)?;
    let tenant_id = Uuid::new_v4();
    let user_id = Uuid::new_v4();
    let permit = Permit::unattended(tenant_id, "operator create-hospital");
    let mut tx = tenant_tx(db, &permit)
        .await
        .map_err(|e| AppError::Internal(format!("tenant tx error: {e}")))?;
    insert_tenant_and_admin(&mut tx, tenant_id, user_id, input, &password_hash).await?;
    record_defaults_and_audit(&mut tx, tenant_id, user_id, input).await?;
    tx.commit().await?;
    Ok(CreatedHospital {
        tenant_id,
        user_id,
        code: input.code.clone(),
    })
}

/// Hashes the initial administrator password with Argon2.
fn hash_password(password: &str) -> Result<String, AppError> {
    Argon2::default()
        .hash_password(password.as_bytes())
        .map(|h| h.to_string())
        .map_err(|e| AppError::Internal(format!("password hash error: {e}")))
}

/// Inserts the tenant row, sets `app.tenant_id`, and inserts the forced-reset admin user.
async fn insert_tenant_and_admin(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: Uuid,
    user_id: Uuid,
    input: &NewHospital,
    password_hash: &str,
) -> Result<(), AppError> {
    sqlx::query(
        "INSERT INTO tenants (id, code, name, hospital_type, config) \
         VALUES ($1, $2, $3, $4::hospital_type, '{}')",
    )
    .bind(tenant_id)
    .bind(&input.code)
    .bind(&input.name)
    .bind(&input.hospital_type)
    .execute(&mut **tx)
    .await?;
    sqlx::query(
        "INSERT INTO users \
           (id, tenant_id, username, email, password_hash, full_name, role, must_change_password) \
         VALUES ($1, $2, $3, $4, $5, $6, 'hospital_admin'::user_role, true)",
    )
    .bind(user_id)
    .bind(tenant_id)
    .bind(&input.admin_username)
    .bind(&input.admin_email)
    .bind(password_hash)
    .bind(&input.admin_full_name)
    .execute(&mut **tx)
    .await?;
    Ok(())
}

/// Applies tenant defaults, initializes onboarding progress, and writes an audit record.
async fn record_defaults_and_audit(
    tx: &mut sqlx::Transaction<'_, sqlx::Postgres>,
    tenant_id: Uuid,
    user_id: Uuid,
    input: &NewHospital,
) -> Result<(), AppError> {
    clinic_defaults::apply(
        tx,
        tenant_id,
        &input.hospital_type,
        input.country_code.as_deref(),
        input.specialty_system.as_deref(),
    )
    .await?;
    sqlx::query(
        "INSERT INTO onboarding_progress (tenant_id, current_step, completed_steps) \
         VALUES ($1, 2, '[1]')",
    )
    .bind(tenant_id)
    .execute(&mut **tx)
    .await?;
    let new_values = json!({
        "code": input.code,
        "name": input.name,
        "hospital_type": input.hospital_type,
    });
    audit_append(
        tx,
        &AuditEntry {
            tenant_id,
            user_id: Some(user_id),
            action: "operator_create_hospital",
            entity_type: "tenant",
            entity_id: Some(tenant_id),
            old_values: None,
            new_values: Some(&new_values),
            ip_address: None,
        },
    )
    .await
    .map_err(AppError::from)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Builds a valid sample `NewHospital` payload for unit tests.
    fn sample() -> NewHospital {
        NewHospital {
            code: "HOSPB".into(),
            name: "City Hospital B".into(),
            hospital_type: "multi_specialty".into(),
            admin_username: "admin_b".into(),
            admin_email: "admin@hospb.example".into(),
            admin_full_name: "Hospital B Admin".into(),
            admin_password: "Strong!Passphrase#9421".into(),
            country_code: Some("IN".into()),
            specialty_system: None,
        }
    }

    #[test]
    fn validates_hospital_and_admin_fields() {
        assert!(validate_new_hospital(&sample()).is_ok());
        let mut empty_type = sample();
        empty_type.hospital_type = "   ".into();
        assert!(validate_new_hospital(&empty_type).is_err());
        let mut weak_pw = sample();
        weak_pw.admin_password = "Strong!HOSPB#Passphrase9".into();
        assert!(validate_new_hospital(&weak_pw).is_err());
        let mut bad_code = sample();
        bad_code.code = "bad code!".into();
        bad_code.admin_email = "not-an-email".into();
        assert!(validate_new_hospital(&bad_code).is_err());
    }
}
